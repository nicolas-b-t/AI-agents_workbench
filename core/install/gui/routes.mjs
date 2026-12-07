import fs from 'node:fs/promises';
import path from 'node:path';
import { detectAll, gitInstallCommand, installGit } from '../detect.mjs';
import {
  buildInstallCommands,
  buildInstallPlan,
  normalizeInstallOptions,
  summarizePlan
} from '../plan.mjs';
import { previewWire, summarizeWire } from '../apply.mjs';
import { runInstall } from '../run.mjs';

/** Construct an Error annotated with HTTP status and machine error code. */
export function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

/**
 * Create the `/api/*` route dispatcher for the visual installer HTTP server.
 */
export function createApiHandler({
  sourceRoot,
  homeDir,
  broker,
  readJsonBody,
  json,
  detectState,
  revealFolder,
  selectFolder,
  setLastInstallDest,
  isAllowedFolderTarget,
  shutdown,
  shutdownSignal
}) {
  let pickingFolder = false;

  async function buildValidatedPlan(req) {
    const body = normalizeInstallOptions(await readJsonBody(req));
    try {
      const plan = await buildInstallPlan(sourceRoot, {
        ...body,
        dest: body.dest || undefined,
        homeDir
      });
      return { body, plan };
    } catch (error) {
      if (!Number.isInteger(error?.status)) error.status = 400;
      if (!error?.code) error.code = 'PLAN_ERROR';
      throw error;
    }
  }

  const routes = Object.freeze({
    'GET /api/state': async (_req, res) => {
      json(res, 200, await detectState(sourceRoot, homeDir));
    },

    'GET /api/result': async (_req, res) => {
      json(res, 200, broker.getSnapshot());
    },

    'GET /api/events': async (req, res) => {
      broker.attachSse(req, res);
    },

    'POST /api/validate': async (req, res) => {
      const { body, plan } = await buildValidatedPlan(req);
      let wirePreview = null;
      if (plan.wire) {
        try {
          wirePreview = summarizeWire(await previewWire(plan));
        } catch (error) {
          wirePreview = { ok: false, actions: [], error: error.message };
        }
      }
      json(res, 200, {
        ok: true,
        plan: summarizePlan(plan),
        wirePreview,
        commands: buildInstallCommands(plan, body.verify)
      });
    },

    'POST /api/install': async (req, res) => {
      if (broker.isRunning()) {
        throw httpError(409, 'JOB_RUNNING', 'An installation is already running');
      }
      const { body, plan } = await buildValidatedPlan(req);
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
        if (result?.dest) setLastInstallDest(result.dest);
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
    },

    'POST /api/install-git': async (_req, res) => {
      if (broker.isRunning()) {
        throw httpError(409, 'JOB_RUNNING', 'Another task is already running');
      }
      const detection = await detectAll({ homeDir });
      if (detection.git.installed) {
        throw httpError(409, 'GIT_PRESENT', 'Git is already installed. Refresh the page.');
      }
      if (!detection.packageManager) {
        throw httpError(400, 'NO_PACKAGE_MANAGER', 'No package manager found. Install Git manually and add it to PATH.');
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
    },

    'POST /api/cancel': async (_req, res) => {
      if (!broker.cancel()) {
        throw httpError(409, 'NO_ACTIVE_JOB', 'No installation is running');
      }
      json(res, 202, { ok: true, cancelling: true });
    },

    'POST /api/pick-folder': async (_req, res) => {
      if (pickingFolder) {
        throw httpError(409, 'PICKER_BUSY', 'A folder dialog is already open');
      }
      pickingFolder = true;
      try {
        json(res, 200, await selectFolder(10 * 60 * 1000, undefined, { signal: shutdownSignal }));
      } finally {
        pickingFolder = false;
      }
    },

    'POST /api/open-folder': async (req, res) => {
      const body = await readJsonBody(req);
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.path !== 'string') {
        throw httpError(400, 'INVALID_PATH', 'Folder path must be a string');
      }
      if (!path.isAbsolute(body.path)) {
        throw httpError(400, 'INVALID_PATH', 'Folder path must be absolute');
      }
      const folder = path.resolve(body.path);
      if (!isAllowedFolderTarget(folder)) {
        throw httpError(403, 'FORBIDDEN_PATH', 'Folder is outside the installer workspace');
      }
      const folderExists = await fs.stat(folder).then((stat) => stat.isDirectory()).catch(() => false);
      if (!folderExists) {
        throw httpError(400, 'FOLDER_MISSING', 'Folder does not exist');
      }
      json(res, 200, revealFolder(folder));
    },

    'POST /api/shutdown': async (_req, res) => {
      json(res, 200, { ok: true });
      setTimeout(() => shutdown(), 50);
    }
  });

  return async function handleApi(req, res, url) {
    const handler = routes[`${req.method} ${url.pathname}`];
    if (!handler) {
      throw httpError(404, 'UNKNOWN_ENDPOINT', 'Unknown endpoint');
    }
    return handler(req, res);
  };
}
