import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveWorkspacePaths } from '../../lib/workspace-paths.mjs';
import { normalizeComparePath } from '../../lib/link-utils.mjs';
import { TARGET_HARNESSES } from '../../compiler/capabilities.mjs';
import { detectAll, gitInstallCommand, installGit, manualHarnessHint } from '../detect.mjs';
import { listPayloadFiles } from '../manifest.mjs';
import {
  buildInstallCommands,
  buildInstallPlan,
  defaultDestination,
  normalizeInstallOptions,
  summarizePlan,
  VERIFY_MODES
} from '../plan.mjs';
import { previewWire, summarizeWire } from '../apply.mjs';
import { runInstall } from '../run.mjs';
import { createJobBroker } from './job-broker.mjs';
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
      const error = new Error('Request body is too large');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request body must be valid JSON');
    error.status = 400;
    throw error;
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
  const detection = await detectAll({ homeDir });
  let payloadTotal = 0;
  let version = null;
  try {
    const payload = await listPayloadFiles(sourceRoot);
    payloadTotal = payload.files.length;
  } catch {
    payloadTotal = 0;
  }
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(sourceRoot, 'package.json'), 'utf8'));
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
    sourceRoot,
    node: detection.node,
    git: detection.git,
    packageManager: detection.packageManager,
    gitInstallCommand: gitSpec ? `${gitSpec.file} ${gitSpec.args.join(' ')}` : null,
    gitInstallAvailable: Boolean(gitSpec) && !detection.git.installed,
    harnesses: detection.harnesses.map((harness) => ({
      ...harness,
      hint: manualHarnessHint(harness.id)
    })),
    defaultDestination: defaultDestination(sourceRoot),
    payloadTotal,
    verifyModes: [...VERIFY_MODES],
    canPickFolder: true,
    defaults: {
      harnesses: detected.length > 0 ? detected : [...TARGET_HARNESSES],
      copyLinks: false,
      wire: false,
      wireCopy: false,
      globalConfig: false,
      linkCli: true,
      verify: 'full'
    }
  };
}

function planOptionsFromBody(body, homeDir) {
  return {
    dest: body.dest || undefined,
    harnesses: body.harnesses,
    copyLinks: body.copyLinks,
    merge: body.merge,
    wire: body.wire,
    wireCopy: body.wireCopy,
    globalConfig: body.globalConfig,
    linkCli: body.linkCli,
    homeDir
  };
}

export async function startGuiServer(options = {}) {
  const { systemRoot: sourceRoot } = resolveWorkspacePaths(options.sourceRoot ?? path.resolve(HERE, '..', '..', '..'));
  const revealFolder = options.openFolder ?? defaultOpenFolder;
  const launchBrowser = options.openBrowser ?? defaultOpenBrowser;
  const selectFolder = options.pickFolder ?? defaultPickFolder;
  const homeDir = options.homeDir;
  const port = Number.isInteger(options.port) ? options.port : 0;
  const idleMs = options.idleMs ?? 30 * 60 * 1000;
  const token = randomBytes(24).toString('hex');

  const broker = createJobBroker();
  let idleTimer = null;
  let closing = false;
  let pickingFolder = false;
  let lastInstallDest = null;
  const closeWaiters = [];
  const startedAt = Date.now();

  function resetIdle() {
    if (idleMs <= 0) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!broker.isRunning()) shutdown();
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

  async function buildValidatedPlan(req) {
    const body = normalizeInstallOptions(await readJsonBody(req));
    const plan = await buildInstallPlan(sourceRoot, planOptionsFromBody(body, homeDir));
    return { body, plan };
  }

  async function handleApi(req, res, url) {
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return json(res, 200, await detectState(sourceRoot, homeDir));
    }

    if (req.method === 'GET' && url.pathname === '/api/result') {
      return json(res, 200, broker.getSnapshot());
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      broker.attachSse(req, res);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/validate') {
      let validated;
      try {
        validated = await buildValidatedPlan(req);
      } catch (error) {
        return json(res, error.status ?? 400, {
          ok: false,
          code: error.code ?? 'PLAN_ERROR',
          message: error.message
        });
      }
      const { body, plan } = validated;

      let wirePreview = null;
      if (plan.wire) {
        try {
          wirePreview = summarizeWire(await previewWire(plan));
        } catch (error) {
          wirePreview = { ok: false, actions: [], error: error.message };
        }
      }

      return json(res, 200, {
        ok: true,
        plan: summarizePlan(plan),
        wirePreview,
        commands: buildInstallCommands(plan, body.verify)
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/install') {
      if (broker.isRunning()) {
        return json(res, 409, { ok: false, code: 'JOB_RUNNING', message: 'An installation is already running' });
      }
      let validated;
      try {
        validated = await buildValidatedPlan(req);
      } catch (error) {
        return json(res, error.status ?? 400, {
          ok: false,
          code: error.code ?? 'PLAN_ERROR',
          message: error.message
        });
      }
      const { body, plan } = validated;
      const handle = broker.start({ kind: 'install' });
      json(res, 202, { ok: true, jobId: handle.job.id });

      const reporter = {
        log: ({ level, message }) => handle.emit({ type: 'log', level, message }),
        phase: ({ id, status, detail }) => handle.emit({ type: 'phase', id, status, detail }),
        check: (entry) => handle.emit({ type: 'check', name: entry.name, ok: entry.ok, detail: entry.detail ?? null })
      };

      runInstall(
        plan,
        {
          verifyMode: body.verify,
          yes: true,
          confirmWire: async () => true,
          signal: handle.job.controller.signal
        },
        reporter
      ).then((result) => {
        if (result?.dest) lastInstallDest = result.dest;
        if (result.ok) {
          const opened = revealFolder(result.dest);
          if (!opened.ok) {
            handle.emit({ type: 'log', level: 'warn', message: `Open the workspace from the result panel: ${opened.reason}` });
          }
        }
        handle.complete(result, {
          type: 'done',
          ok: result.ok,
          dest: result.dest,
          logPaths: result.logs?.written ?? []
        });
      }).catch((error) => {
        if (error?.code === 'ABORT_ERR') {
          handle.cancel('Installation cancelled');
        } else {
          handle.fail(error instanceof Error ? error.message : String(error));
        }
      });

      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/install-git') {
      if (broker.isRunning()) {
        return json(res, 409, { ok: false, code: 'JOB_RUNNING', message: 'Another task is already running' });
      }
      const detection = await detectAll({ homeDir });
      if (detection.git.installed) {
        return json(res, 409, {
          ok: false,
          code: 'GIT_PRESENT',
          message: 'Git is already installed. Refresh the page.'
        });
      }
      if (!detection.packageManager) {
        return json(res, 400, {
          ok: false,
          code: 'NO_PACKAGE_MANAGER',
          message: 'No package manager found. Install Git manually and add it to PATH.'
        });
      }

      const spec = gitInstallCommand(detection.packageManager);
      const command = `${spec.file} ${spec.args.join(' ')}`;
      const handle = broker.start({ kind: 'git' });
      json(res, 202, { ok: true, jobId: handle.job.id, command });
      handle.emit({ type: 'log', level: 'info', message: `running ${command}` });

      installGit({
        packageManager: detection.packageManager,
        onLog: (line) => handle.emit({ type: 'log', level: 'info', message: line }),
        signal: handle.job.controller.signal
      }).then(async (resGit) => {
        if (resGit.aborted) {
          handle.cancel('Git installation cancelled');
          return;
        }
        if (resGit.error) {
          handle.fail(resGit.error);
          return;
        }
        const refreshed = await detectAll({ homeDir });
        if (resGit.ok && refreshed.git.installed) {
          handle.complete(
            { ok: true, git: refreshed.git, command },
            { type: 'done', ok: true, git: refreshed.git }
          );
          return;
        }
        const detail = resGit.tail.trim().split(/\r?\n/).slice(-3).join(' ')
          || `Command failed with exit code ${resGit.exitCode}`;
        handle.fail(detail);
      }).catch((error) => {
        handle.fail(error instanceof Error ? error.message : String(error));
      });

      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/cancel') {
      if (!broker.cancel()) {
        return json(res, 409, { ok: false, code: 'NO_ACTIVE_JOB', message: 'No installation is running' });
      }
      return json(res, 202, { ok: true, cancelling: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/pick-folder') {
      if (pickingFolder) {
        return json(res, 409, { ok: false, code: 'PICKER_BUSY', message: 'A folder dialog is already open' });
      }
      pickingFolder = true;
      try {
        return json(res, 200, await selectFolder(10 * 60 * 1000));
      } finally {
        pickingFolder = false;
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/open-folder') {
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.path !== 'string') {
        return json(res, 400, { ok: false, code: 'INVALID_PATH', message: 'Folder path must be a string' });
      }
      const raw = body.path;
      const folder = path.resolve(raw);
      const isAbsolute = path.isAbsolute(raw);
      if (!isAbsolute) {
        return json(res, 400, { ok: false, code: 'INVALID_PATH', message: 'Folder path must be absolute' });
      }
      if (!isAllowedFolderTarget(folder)) {
        return json(res, 403, { ok: false, code: 'FORBIDDEN_PATH', message: 'Folder is outside the installer workspace' });
      }
      const folderExists = await fs.stat(folder).then((stat) => stat.isDirectory()).catch(() => false);
      if (!folderExists) return json(res, 400, { ok: false, code: 'FOLDER_MISSING', message: 'Folder does not exist' });
      return json(res, 200, revealFolder(folder));
    }

    if (req.method === 'POST' && url.pathname === '/api/shutdown') {
      json(res, 200, { ok: true });
      setTimeout(() => shutdown(), 50);
      return;
    }

    return json(res, 404, { ok: false, code: 'UNKNOWN_ENDPOINT', message: 'Unknown endpoint' });
  }

  const server = http.createServer(async (req, res) => {
    resetIdle();
    try {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${actualPort}`);
      const isApi = url.pathname.startsWith('/api/');
      if (!isAllowedHost(req)) {
        return isApi
          ? json(res, 403, { ok: false, code: 'HOST_NOT_ALLOWED', message: 'Host not allowed' })
          : text(res, 403, 'Host not allowed');
      }

      if (url.pathname === '/favicon.ico') {
        res.writeHead(204).end();
        return;
      }

      const isPublicAsset = req.method === 'GET' && (url.pathname === '/app.js' || url.pathname === '/styles.css');
      if (!isPublicAsset && !isAuthorized(req, url)) {
        return isApi
          ? json(res, 401, { ok: false, code: 'UNAUTHORIZED', message: 'Missing or invalid token. Open the URL printed in the terminal.' })
          : text(res, 401, 'Missing or invalid token. Open the URL printed in the terminal.');
      }
      if (req.method !== 'GET' && !isAllowedOrigin(req)) {
        return isApi
          ? json(res, 403, { ok: false, code: 'ORIGIN_NOT_ALLOWED', message: 'Origin not allowed' })
          : text(res, 403, 'Origin not allowed');
      }
      if (isApi && !isSameOriginFetch(req)) {
        return json(res, 403, { ok: false, code: 'CROSS_SITE_BLOCKED', message: 'Cross-site request blocked' });
      }

      if (url.pathname === '/' || url.pathname === '/index.html') {
        res.setHeader('Set-Cookie', `aiw_token=${token}; HttpOnly; SameSite=Strict; Path=/`);
        return serveIndex(res);
      }

      if (req.method === 'GET' && (url.pathname === '/app.js' || url.pathname === '/styles.css')) {
        const name = url.pathname.slice(1);
        const file = path.join(PUBLIC_DIR, name);
        const body = await fs.readFile(file);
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
      json(res, status, {
        ok: false,
        code: error?.code ?? 'SERVER_ERROR',
        message: error instanceof Error ? error.message : String(error)
      });
    }
  });

  function shutdown() {
    if (closing) return;
    closing = true;
    if (idleTimer) clearTimeout(idleTimer);
    broker.closeAll();
    server.close(() => {
      for (const resolve of closeWaiters) resolve();
      closeWaiters.length = 0;
    });
    server.closeAllConnections?.();
    setTimeout(() => {
      for (const resolve of closeWaiters) resolve();
      closeWaiters.length = 0;
    }, 2000).unref?.();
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
