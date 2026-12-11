import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCliLink } from '../cli-link.mjs';
import { normalizeComparePath } from '../../lib/link-utils.mjs';
import { TARGET_HARNESSES } from '../../harnesses/registry.mjs';
import { detectAll, gitInstallCommand, manualHarnessHint } from '../detect.mjs';
import { listPayloadFiles, resolveInstallSource } from '../manifest.mjs';
import { defaultDestination, VERIFY_MODES } from '../plan.mjs';
import { createJobBroker } from './job-broker.mjs';
import { createApiHandler, httpError } from './routes.mjs';
import { openBrowser as defaultOpenBrowser, openFolder as defaultOpenFolder, pickFolder as defaultPickFolder } from './platform-shell.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, 'public');
const BODY_LIMIT = 64 * 1024;

const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8'
});

function json(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers
  });
  res.end(body);
}

function text(res, status, body, contentType = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) {
      throw httpError(413, 'BODY_TOO_LARGE', 'Request body is too large');
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
}

function parseCookies(header) {
  const cookies = Object.create(null);
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    if (!key) continue;
    const rawVal = part.slice(index + 1).trim();
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function safeEqualToken(candidate, expected) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

async function detectState(sourceRoot, homeDir) {
  const { source, distributionRoot } = resolveInstallSource(sourceRoot);
  const [detection, cliLink] = await Promise.all([detectAll({ homeDir }), checkCliLink()]);
  let payloadTotal = 0;
  let version = null;
  try {
    const payload = await listPayloadFiles(sourceRoot);
    payloadTotal = payload.files.length;
  } catch {
    payloadTotal = 0;
  }
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(source, 'package.json'), 'utf8'));
    version = typeof pkg.version === 'string' ? pkg.version : null;
  } catch {
    version = null;
  }
  const detected = detection.harnesses.filter((harness) => harness.detected).map((harness) => harness.id);
  const gitSpec = detection.packageManager ? gitInstallCommand(detection.packageManager) : null;
  return {
    version,
    platform: process.platform,
    arch: process.arch,
    sourceRoot: distributionRoot,
    cliLink,
    node: detection.node,
    git: detection.git,
    packageManager: detection.packageManager,
    gitInstallCommand: gitSpec ? `${gitSpec.file} ${gitSpec.args.join(' ')}` : null,
    gitInstallAvailable: Boolean(gitSpec) && !detection.git.installed,
    harnesses: detection.harnesses.map((harness) => ({
      ...harness,
      hint: manualHarnessHint(harness.id)
    })),
    defaultDestination: defaultDestination(distributionRoot),
    payloadTotal,
    verifyModes: [...VERIFY_MODES],
    canPickFolder: true,
    defaults: {
      harnesses: detected.length > 0 ? detected : [...TARGET_HARNESSES],
      copyLinks: false,
      wire: false,
      wireCopy: false,
      globalConfig: false,
      linkCli: false,
      verify: 'full'
    }
  };
}

function sendErrorResponse(res, isApi, status, code, message) {
  return isApi
    ? json(res, status, { ok: false, code, message })
    : text(res, status, message);
}

export async function startGuiServer(options = {}) {
  const { distributionRoot: sourceRoot } = resolveInstallSource(options.sourceRoot ?? path.resolve(HERE, '..', '..', '..'));
  const revealFolder = options.openFolder ?? defaultOpenFolder;
  const launchBrowser = options.openBrowser ?? defaultOpenBrowser;
  const selectFolder = options.pickFolder ?? defaultPickFolder;
  const homeDir = options.homeDir;
  const port = Number.isInteger(options.port) ? options.port : 0;
  const idleMs = options.idleMs ?? 30 * 60 * 1000;
  const token = randomBytes(24).toString('hex');

  const broker = createJobBroker();
  const shutdownController = new AbortController();
  let idleTimer = null;
  let closing = false;
  let lastInstallDest = null;
  const startedAt = Date.now();

  function resetIdle() {
    if (idleMs <= 0) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (broker.isRunning()) {
        resetIdle();
        return;
      }
      shutdown();
    }, idleMs);
    if (typeof idleTimer.unref === 'function') idleTimer.unref();
  }

  function isAuthorized(req, url) {
    const queryToken = url.searchParams.get('token');
    const headerToken = req.headers['x-aiw-token'];
    const cookieToken = parseCookies(req.headers.cookie).aiw_token;
    return [queryToken, headerToken, cookieToken].some((value) => safeEqualToken(value, token));
  }

  function isAllowedHost(req) {
    const host = String(req.headers.host ?? '');
    return /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host);
  }

  function isAllowedOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    return origin === `http://127.0.0.1:${actualPort}` || origin === `http://localhost:${actualPort}`;
  }

  function isSameOriginFetch(req) {
    const fetchSite = req.headers['sec-fetch-site'];
    if (!fetchSite) return true;
    return fetchSite === 'same-origin' || fetchSite === 'none';
  }

  function isAllowedFolderTarget(folder) {
    const normalized = normalizeComparePath(folder);
    const allowed = [sourceRoot, lastInstallDest].filter(Boolean).map(normalizeComparePath);
    return allowed.includes(normalized);
  }

  async function serveIndex(res) {
    const template = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'), 'utf8');
    const body = template.replaceAll('__AIW_TOKEN__', token);
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES['.html'],
      'Cache-Control': 'no-store',
      'Content-Security-Policy':
        "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(body);
  }

  const handleApi = createApiHandler({
    sourceRoot,
    homeDir,
    broker,
    readJsonBody,
    json,
    detectState,
    revealFolder,
    selectFolder,
    setLastInstallDest: (dest) => { lastInstallDest = dest; },
    isAllowedFolderTarget,
    shutdown,
    shutdownSignal: shutdownController.signal
  });

  const server = http.createServer(async (req, res) => {
    let isApi = false;
    try {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${actualPort}`);
      isApi = url.pathname.startsWith('/api/');
      if (!isAllowedHost(req)) {
        return sendErrorResponse(res, isApi, 403, 'HOST_NOT_ALLOWED', 'Host not allowed');
      }

      if (url.pathname === '/favicon.ico') {
        res.writeHead(204).end();
        return;
      }

      const isPublicAsset = req.method === 'GET' && (url.pathname === '/app.js' || url.pathname === '/styles.css');
      if (!isPublicAsset && !isAuthorized(req, url)) {
        return sendErrorResponse(res, isApi, 401, 'UNAUTHORIZED', 'Missing or invalid token. Open the URL printed in the terminal.');
      }
      if (req.method !== 'GET' && !isAllowedOrigin(req)) {
        return sendErrorResponse(res, isApi, 403, 'ORIGIN_NOT_ALLOWED', 'Origin not allowed');
      }
      if (isApi && !isSameOriginFetch(req)) {
        return json(res, 403, { ok: false, code: 'CROSS_SITE_BLOCKED', message: 'Cross-site request blocked' });
      }
      if (!isPublicAsset) resetIdle();

      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.setHeader('Set-Cookie', `aiw_token=${token}; HttpOnly; SameSite=Strict; Path=/`);
        return serveIndex(res);
      }

      if (isPublicAsset) {
        const name = url.pathname.slice(1);
        const body = await fs.readFile(path.join(PUBLIC_DIR, name));
        res.writeHead(200, {
          'Content-Type': CONTENT_TYPES[path.extname(name)] ?? 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(body);
        return;
      }

      if (isApi) {
        return await handleApi(req, res, url);
      }

      return text(res, 404, 'Not found');
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const status = Number.isInteger(error?.status) ? error.status : 500;
      const message = error instanceof Error ? error.message : String(error);
      sendErrorResponse(res, isApi, status, error?.code ?? 'SERVER_ERROR', message);
    }
  });

  function shutdown() {
    if (closing) return;
    closing = true;
    if (idleTimer) clearTimeout(idleTimer);
    shutdownController.abort();
    broker.closeAll();
    server.close();
    server.closeAllConnections?.();
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  const actualPort = server.address().port;
  const url = `http://127.0.0.1:${actualPort}/?token=${token}`;
  resetIdle();

  if (options.open !== false) launchBrowser(url);

  return {
    url,
    port: actualPort,
    token,
    sourceRoot,
    startedAt,
    openFolder: revealFolder,
    async close() {
      if (!server.listening) return;
      shutdown();
      await new Promise((resolve) => {
        server.once('close', resolve);
        setTimeout(resolve, 3000).unref?.();
      });
    },
    waitUntilClosed() {
      if (!server.listening) return Promise.resolve();
      return new Promise((resolve) => server.once('close', resolve));
    },
    getJob() {
      return broker.getJob();
    }
  };
}
