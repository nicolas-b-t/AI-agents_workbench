import http from 'node:http';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveWorkspacePaths } from '../../lib/workspace-paths.mjs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TARGET_HARNESSES } from '../../compiler/capabilities.mjs';
import { detectAll, gitInstallCommand, manualHarnessHint } from '../detect.mjs';
import { listPayloadFiles } from '../manifest.mjs';
import { buildInstallPlan, defaultDestination } from '../plan.mjs';
import { previewWire, summarizeWire } from '../apply.mjs';
import { runInstall } from '../run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, 'public');
const BODY_LIMIT = 64 * 1024;
const VERIFY_MODES = Object.freeze(['full', 'basic', 'none']);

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
  const cookies = {};
  for (const part of String(header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return cookies;
}

function normalizeOptions(body = {}) {
  const harnesses = Array.isArray(body.harnesses)
    ? body.harnesses.filter((id) => TARGET_HARNESSES.includes(id))
    : undefined;
  return {
    dest: String(body.dest ?? '').trim(),
    harnesses,
    copyLinks: Boolean(body.copyLinks),
    merge: Boolean(body.merge),
    wire: Boolean(body.wire),
    wireCopy: Boolean(body.wireCopy),
    globalConfig: Boolean(body.globalConfig),
    linkCli: Boolean(body.linkCli),
    verify: VERIFY_MODES.includes(body.verify) ? body.verify : 'full'
  };
}

function summarizePlan(plan) {
  return {
    dest: plan.dest,
    name: plan.name,
    version: plan.version,
    harnesses: plan.harnesses,
    harnessesChanged: plan.harnessesChanged,
    localConfig: Boolean(plan.localConfig),
    payloadTotal: plan.payloadTotal,
    skippedCount: plan.skippedCount,
    modules: plan.modules.map((module) => module.id),
    baselineStandards: plan.baselineStandards,
    wire: plan.wire,
    wireCopy: plan.wireCopy,
    globalConfig: plan.globalConfig,
    linkCli: plan.linkCli,
    warnings: plan.warnings
  };
}

function buildCommands(plan, verify) {
  const commands = [
    { label: 'Copy template', command: `${plan.payloadTotal} files to ${plan.dest}` },
    { label: 'Generate adapters and maps', command: 'node .aiw/core/cli.mjs sync' }
  ];
  if (verify !== 'none') commands.push({ label: 'Verify installation', command: `verification: ${verify}` });
  if (plan.globalConfig) commands.push({ label: 'Global config', command: 'node core/cli.mjs config init --global' });
  if (plan.wire) commands.push({ label: 'Wire skills', command: `node core/cli.mjs wire --apply${plan.wireCopy ? ' --copy' : ''}` });
  if (plan.linkCli) commands.push({ label: 'Global aiw link', command: 'npm link' });
  return commands;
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

function pickFolderCommand(platform) {
  if (platform === 'win32') {
    const script = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$dialog.Description = 'Select the installation folder'",
      '$dialog.UseDescriptionForTitle = $true',
      'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) {',
      '  [Console]::Out.Write($dialog.SelectedPath)',
      '}'
    ].join('; ');
    return { file: 'powershell.exe', args: ['-NoProfile', '-STA', '-Command', script] };
  }
  if (platform === 'darwin') {
    return {
      file: 'osascript',
      args: ['-e', 'POSIX path of (choose folder with prompt "Select the installation folder")']
    };
  }
  return { file: 'zenity', args: ['--file-selection', '--directory', '--title=Select the installation folder'] };
}

function runChild(file, args, timeoutMs) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    const child = spawn(file, args, { windowsHide: true });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill();
      resolve({ ok: false, reason: 'The folder dialog timed out' });
    }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, reason: error.code === 'ENOENT' ? `${file} is not available` : error.message });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const value = stdout.trim();
      if (code === 0 && value) resolve({ ok: true, path: value });
      else resolve({ ok: false, reason: stderr.trim() || 'No folder selected' });
    });
  });
}

function openBrowser(url) {
  const command = process.platform === 'win32'
    ? { file: 'cmd.exe', args: ['/d', '/s', '/c', 'start', '""', url] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [url] }
      : { file: 'xdg-open', args: [url] };
  try {
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The URL is printed, so the operator can open it manually.
  }
}

function openFolder(folder) {
  const command = process.platform === 'win32'
    ? { file: 'explorer.exe', args: [folder] }
    : process.platform === 'darwin'
      ? { file: 'open', args: [folder] }
      : { file: 'xdg-open', args: [folder] };
  try {
    const child = spawn(command.file, command.args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

export async function startGuiServer(options = {}) {
  const { systemRoot: sourceRoot } = resolveWorkspacePaths(options.sourceRoot ?? path.resolve(HERE, '..', '..', '..'));
  const revealFolder = options.openFolder ?? openFolder;
  const homeDir = options.homeDir;
  const port = Number.isInteger(options.port) ? options.port : 0;
  const idleMs = options.idleMs ?? 30 * 60 * 1000;
  const token = randomBytes(24).toString('hex');

  let activeJob = null;
  let idleTimer = null;
  let closing = false;
  let eventSeq = 0;
  const sseClients = new Set();
  const closeWaiters = [];
  const startedAt = Date.now();

  const job = () => activeJob;

  function emit(event) {
    if (!activeJob) return;
    const indexed = { seq: ++eventSeq, jobId: activeJob.id, ...event };
    activeJob.events.push(indexed);
    for (const client of sseClients) writeEvent(client, indexed);
  }

  function writeEvent(res, event) {
    res.write(`id: ${event.seq}\n`);
    res.write(`event: ${event.type}\n`);
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  }

  function resetIdle() {
    if (idleMs <= 0) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!activeJob || activeJob.status !== 'running') shutdown();
    }, idleMs);
    if (typeof idleTimer.unref === 'function') idleTimer.unref();
  }

  function isAuthorized(req, url) {
    const queryToken = url.searchParams.get('token');
    const headerToken = req.headers['x-aiw-token'];
    const cookieToken = parseCookies(req.headers.cookie).aiw_token;
    return [queryToken, headerToken, cookieToken].some((value) => value === token);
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

  async function handleApi(req, res, url) {
    if (req.method === 'GET' && url.pathname === '/api/state') {
      const state = await detectState(sourceRoot, homeDir);
      return json(res, 200, state);
    }

    if (req.method === 'GET' && url.pathname === '/api/result') {
      if (!activeJob) return json(res, 200, { status: 'idle', result: null, error: null, events: [] });
      return json(res, 200, {
        jobId: activeJob.id,
        kind: activeJob.kind ?? 'install',
        status: activeJob.status,
        result: activeJob.result,
        error: activeJob.error,
        events: activeJob.events.slice(-500)
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('retry: 2000\n\n');
      const lastId = Number(req.headers['last-event-id'] ?? 0);
      if (activeJob) {
        for (const event of activeJob.events) {
          if (event.seq > lastId) writeEvent(res, event);
        }
      }
      const client = res;
      sseClients.add(client);
      req.on('close', () => sseClients.delete(client));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/validate') {
      const body = normalizeOptions(await readJsonBody(req));
      let plan;
      try {
        plan = await buildInstallPlan(sourceRoot, {
          dest: body.dest || undefined,
          harnesses: body.harnesses,
          copyLinks: body.copyLinks,
          merge: body.merge,
          wire: body.wire,
          wireCopy: body.wireCopy,
          globalConfig: body.globalConfig,
          linkCli: body.linkCli,
          homeDir
        });
      } catch (error) {
        return json(res, 400, {
          ok: false,
          code: error.code ?? 'PLAN_ERROR',
          message: error.message
        });
      }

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
        commands: buildCommands(plan, body.verify)
      });
    }

    if (req.method === 'POST' && url.pathname === '/api/install') {
      if (activeJob && activeJob.status === 'running') {
        return json(res, 409, { ok: false, message: 'An installation is already running' });
      }
      const body = normalizeOptions(await readJsonBody(req));
      let plan;
      try {
        plan = await buildInstallPlan(sourceRoot, {
          dest: body.dest || undefined,
          harnesses: body.harnesses,
          copyLinks: body.copyLinks,
          merge: body.merge,
          wire: body.wire,
          wireCopy: body.wireCopy,
          globalConfig: body.globalConfig,
          linkCli: body.linkCli,
          homeDir
        });
      } catch (error) {
        return json(res, 400, { ok: false, code: error.code ?? 'PLAN_ERROR', message: error.message });
      }

      const controller = new AbortController();
      activeJob = {
        id: randomBytes(6).toString('hex'),
        status: 'running',
        events: [],
        result: null,
        error: null,
        controller,
        startedAt: Date.now()
      };
      const current = activeJob;

      json(res, 202, { ok: true, jobId: current.id });

      const reporter = {
        log: ({ level, message }) => emit({ type: 'log', level, message }),
        phase: ({ id, status, detail }) => emit({ type: 'phase', id, status, detail }),
        check: (entry) => emit({ type: 'check', name: entry.name, ok: entry.ok, detail: entry.detail ?? null })
      };

      runInstall(
        plan,
        {
          verifyMode: body.verify,
          yes: true,
          confirmWire: async () => true,
          signal: controller.signal
        },
        reporter
      ).then((result) => {
        if (current.status !== 'running') return;
        current.status = 'done';
        current.result = result;
        if (result.ok) {
          const opened = revealFolder(result.dest);
          if (!opened.ok) emit({ type: 'log', level: 'warn', message: `Open the workspace from the result panel: ${opened.reason}` });
        }
        emit({ type: 'done', ok: result.ok, dest: result.dest, logPaths: result.logs?.written ?? [] });
      }).catch((error) => {
        if (current.status !== 'running') return;
        if (error?.code === 'ABORT_ERR') {
          current.status = 'cancelled';
          emit({ type: 'cancelled', message: 'Installation cancelled' });
        } else {
          current.status = 'error';
          current.error = error instanceof Error ? error.message : String(error);
          emit({ type: 'failed', message: current.error });
        }
      });

      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/install-git') {
      if (activeJob && activeJob.status === 'running') {
        return json(res, 409, { ok: false, message: 'Another task is already running' });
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
      const controller = new AbortController();
      activeJob = {
        id: randomBytes(6).toString('hex'),
        kind: 'git',
        status: 'running',
        events: [],
        result: null,
        error: null,
        controller,
        startedAt: Date.now()
      };
      const current = activeJob;
      json(res, 202, { ok: true, jobId: current.id, command });
      emit({ type: 'log', level: 'info', message: `running ${command}` });

      let child;
      try {
        child = spawn(spec.file, spec.args, { windowsHide: true });
      } catch (error) {
        current.status = 'error';
        current.error = error.message;
        emit({ type: 'failed', message: current.error });
        return;
      }

      let tail = '';
      const onData = (chunk) => {
        const text = String(chunk);
        tail = `${tail}${text}`.slice(-4000);
        for (const line of text.split(/\r?\n/)) {
          const value = line.trim();
          if (value) emit({ type: 'log', level: 'info', message: value.slice(0, 500) });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);

      const onAbort = () => {
        try {
          child.kill();
        } catch {
          // The process may already be gone.
        }
      };
      controller.signal.addEventListener('abort', onAbort);

      child.on('error', (error) => {
        controller.signal.removeEventListener('abort', onAbort);
        if (current.status !== 'running') return;
        current.status = 'error';
        current.error = error.message;
        emit({ type: 'failed', message: current.error });
      });

      child.on('close', async (code) => {
        controller.signal.removeEventListener('abort', onAbort);
        if (current.status !== 'running') return;
        if (controller.signal.aborted) {
          current.status = 'cancelled';
          emit({ type: 'cancelled', message: 'Git installation cancelled' });
          return;
        }
        const refreshed = await detectAll({ homeDir });
        if (code === 0 && refreshed.git.installed) {
          current.status = 'done';
          current.result = { ok: true, git: refreshed.git, command };
          emit({ type: 'done', ok: true, git: refreshed.git });
        } else {
          current.status = 'error';
          current.error = tail.trim().split(/\r?\n/).slice(-3).join(' ') || `Command failed with exit code ${code}`;
          emit({ type: 'failed', message: current.error });
        }
      });

      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/cancel') {
      if (!activeJob || activeJob.status !== 'running') {
        return json(res, 409, { ok: false, message: 'No installation is running' });
      }
      activeJob.controller.abort();
      emit({ type: 'log', level: 'warn', message: 'cancel requested' });
      return json(res, 202, { ok: true, cancelling: true });
    }

    if (req.method === 'POST' && url.pathname === '/api/pick-folder') {
      const dialog = pickFolderCommand(process.platform);
      const result = await runChild(dialog.file, dialog.args, 10 * 60 * 1000);
      return json(res, 200, result);
    }

    if (req.method === 'POST' && url.pathname === '/api/open-folder') {
      const body = await readJsonBody(req);
      const raw = String(body.path ?? '');
      const folder = path.resolve(raw);
      const isAbsolute = path.isAbsolute(raw);
      const exists = isAbsolute ? await fs.stat(folder).then((stat) => stat.isDirectory()).catch(() => false) : false;
      if (!exists) return json(res, 400, { ok: false, message: 'Folder does not exist' });
      return json(res, 200, revealFolder(folder));
    }

    if (req.method === 'POST' && url.pathname === '/api/shutdown') {
      json(res, 200, { ok: true });
      setTimeout(() => shutdown(), 50);
      return;
    }

    return json(res, 404, { ok: false, message: 'Unknown endpoint' });
  }

  const server = http.createServer(async (req, res) => {
    resetIdle();
    try {
      if (!isAllowedHost(req)) return text(res, 403, 'Host not allowed');

      const url = new URL(req.url ?? '/', `http://127.0.0.1:${actualPort}`);
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204).end();
        return;
      }

      const isPublicAsset = req.method === 'GET' && (url.pathname === '/app.js' || url.pathname === '/styles.css');
      if (!isPublicAsset && !isAuthorized(req, url)) {
        return text(res, 401, 'Missing or invalid token. Open the URL printed in the terminal.');
      }
      if (req.method !== 'GET' && !isAllowedOrigin(req)) {
        return text(res, 403, 'Origin not allowed');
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

      if (url.pathname.startsWith('/api/')) {
        return await handleApi(req, res, url);
      }

      return text(res, 404, 'Not found');
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      const status = Number.isInteger(error?.status) ? error.status : 500;
      json(res, status, { ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  });

  function shutdown() {
    if (closing) return;
    closing = true;
    if (idleTimer) clearTimeout(idleTimer);
    if (activeJob?.status === 'running') activeJob.controller.abort();
    for (const client of sseClients) client.end();
    sseClients.clear();
    server.close(() => {
      for (const resolve of closeWaiters) resolve();
      closeWaiters.length = 0;
    });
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

  if (options.open !== false) openBrowser(url);

  return {
    url,
    port: actualPort,
    token,
    sourceRoot,
    startedAt,
    openFolder,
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
      return job();
    }
  };
}
