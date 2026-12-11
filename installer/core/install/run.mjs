import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ensureWithinRoot,
  exists,
  readTextLF,
  writePrivateJsonLF,
  writeTextLF
} from '../lib/fs-utils.mjs';
import { LAYOUT_MARKER, OPERATOR_LAYOUT } from '../lib/workspace-paths.mjs';
import { syncWorkspace } from '../compiler/index.mjs';
import { initConfigFile, resolveGlobalConfigPath } from '../config/index.mjs';
import { applyGlobalWire } from '../wire/index.mjs';
import { requireCliLinkAvailable, runNpm } from './cli-link.mjs';
import { requireEmptyDestination } from './plan.mjs';
import { verifyInstall } from './verify.mjs';

const SILENT_REPORTER = Object.freeze({
  log() {},
  phase() {},
  check() {}
});

function abortError() {
  const error = new Error('Installation cancelled');
  error.code = 'ABORT_ERR';
  return error;
}

function createInstallLogger({ sourceRoot, systemRoot }) {
  const lines = [];
  const startedAt = new Date().toISOString();
  const stamp = startedAt.replace(/[:.]/g, '-');
  const sourceLog = path.join(sourceRoot, 'tmp', 'install', `install-${stamp}.log`);
  const destLog = path.join(systemRoot, 'tmp', 'install.log');

  function push(level, message) {
    lines.push(`[${new Date().toISOString()}] ${level.padEnd(6)} ${message}`);
  }

  return {
    sourceLog,
    destLog,
    startedAt,
    lines,
    info: (message) => push('INFO', message),
    warn: (message) => push('WARN', message),
    error: (message) => push('ERROR', message),
    action: (message) => push('ACTION', message),
    async flush({ writeDestination = true } = {}) {
      const body = `${lines.join('\n')}\n`;
      const written = [];
      try {
        await writeTextLF(sourceLog, body);
        written.push(sourceLog);
      } catch {
        // A read-only source checkout must not fail the installation.
      }
      if (writeDestination) {
        try {
          await writeTextLF(destLog, body);
          written.push(destLog);
        } catch {
          // The install report already contains the full result.
        }
      }
      return { sourceLog, destLog, written };
    }
  };
}

export async function copyPayload(plan) {
  await fs.mkdir(plan.dest, { recursive: true });
  await requireEmptyDestination(plan.dest);
  await fs.mkdir(ensureWithinRoot(plan.dest, plan.systemRoot));
  for (const file of plan.payload) {
    const target = ensureWithinRoot(plan.systemRoot, file.relPath);
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (file.text) {
      const content = await readTextLF(file.absPath);
      await fs.writeFile(target, content && !content.endsWith('\n') ? `${content}\n` : content, { flag: 'wx' });
    } else {
      await fs.copyFile(file.absPath, target, fs.constants.COPYFILE_EXCL);
    }
  }
  for (const folder of OPERATOR_LAYOUT.allDirs) {
    await fs.mkdir(ensureWithinRoot(plan.dest, folder), { recursive: true });
  }
  for (const { source, target } of OPERATOR_LAYOUT.seededFiles) {
    await fs.copyFile(path.join(plan.systemRoot, source), ensureWithinRoot(plan.dest, target), fs.constants.COPYFILE_EXCL);
  }
  await fs.writeFile(path.join(plan.systemRoot, LAYOUT_MARKER), '{"version":1}\n', { flag: 'wx' });
  return { copied: plan.payload.length, skipped: 0 };
}

export async function writeLocalConfig(plan) {
  if (!plan.localConfig) return { written: false, reason: 'baseline selection' };
  const target = ensureWithinRoot(plan.systemRoot, 'workspace.local.json');
  if (await exists(target)) {
    return { written: false, path: target, reason: 'workspace.local.json already exists' };
  }
  await writePrivateJsonLF(target, plan.localConfig);
  return { written: true, path: target };
}

export async function runSync(plan) {
  return syncWorkspace(plan.dest, { copyLinks: plan.copyLinks, ignoreGlobal: true });
}

export async function ensureGlobalConfig(plan) {
  const target = resolveGlobalConfigPath({
    globalConfigPath: plan.globalConfigPath,
    homeDir: plan.homeDir
  });
  if (await exists(target)) {
    return { created: false, path: target, reason: 'global config already exists' };
  }
  try {
    const result = await initConfigFile(plan.dest, {
      scope: 'global',
      globalConfigPath: plan.globalConfigPath,
      homeDir: plan.homeDir
    });
    return { created: true, path: result.path };
  } catch (err) {
    return {
      created: false,
      path: target,
      reason: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function linkWorkspaceCli(plan, { signal, timeoutMs = 120000 } = {}) {
  const res = await runNpm('link', {
    cwd: plan.systemRoot,
    timeoutMs,
    signal
  });
  const trimmed = res.tail.trim().slice(-2000);
  const output = res.error ? (trimmed || res.error) : trimmed;
  return {
    ok: res.ok,
    command: 'npm link',
    output
  };
}

export async function previewWire(plan) {
  return applyGlobalWire(plan.dest, {
    homeDir: plan.homeDir,
    harnesses: plan.harnesses,
    dryRun: true,
    copy: plan.wireCopy,
    globalConfigPath: plan.globalConfigPath
  });
}

export async function applyWire(plan) {
  return applyGlobalWire(plan.dest, {
    homeDir: plan.homeDir,
    harnesses: plan.harnesses,
    dryRun: false,
    copy: plan.wireCopy,
    globalConfigPath: plan.globalConfigPath
  });
}

export function summarizeWire(result) {
  if (!result) return null;
  return {
    ok: Boolean(result.ok),
    dryRun: Boolean(result.dryRun),
    actions: (result.actions ?? []).map((action) => ({
      harness: action.harness,
      destination: action.destination,
      mode: action.mode,
      applied: Boolean(action.applied),
      conflict: Boolean(action.conflict),
      reason: action.reason ?? null
    }))
  };
}

/**
 * Apply a prepared installation plan. The CLI and the visual installer call
 * this module, so both paths run the same copy, sync, verify, wire, and link
 * steps. The reporter receives structured events for progress display.
 */
export async function runInstall(plan, options = {}, reporter = SILENT_REPORTER) {
  const {
    verifyMode = 'full',
    yes = false,
    linkCliRunner,
    checkCliLink,
    confirmWire,
    signal
  } = options;

  const emitLog = (level, message) => reporter.log?.({ level, message });
  const emitPhase = (id, status, detail) => reporter.phase?.({ id, status, detail });
  const emitCheck = (entry) => reporter.check?.(entry);
  const throwIfAborted = () => {
    if (signal?.aborted) throw abortError();
  };

  const logger = createInstallLogger({ sourceRoot: plan.source, systemRoot: plan.systemRoot });
  const emit = (level, message) => {
    logger[level](message);
    emitLog(level, message);
  };

  emit('info', `install start source=${plan.source}`);
  emit('info', `destination=${plan.dest}`);
  emit('info', `harnesses=${plan.harnesses.join(',')}`);
  emit('info', `localConfig=${plan.localConfig ? 'workspace.local.json' : 'baseline'}`);
  emit('info', `verification=${verifyMode}`);
  emit('info', `integrations globalConfig=${plan.globalConfig} wire=${plan.wire} wireCopy=${plan.wireCopy} linkCli=${plan.linkCli}`);

  let copy;
  let local;
  let sync;
  let verification;
  let globalResult = null;
  let wireResult = null;
  let linkResult = null;

  try {
    throwIfAborted();
    if (plan.linkCli) await requireCliLinkAvailable(checkCliLink, { signal });
    emitPhase('copy', 'start');
    copy = await copyPayload(plan);
    emit('action', `copied=${copy.copied} skipped=${copy.skipped} total=${plan.payloadTotal}`);
    emitPhase('copy', 'ok', `${copy.copied} files copied`);

    emitPhase('local-config', 'start');
    local = await writeLocalConfig(plan);
    emit('info', `localConfigWritten=${local.written}${local.reason ? ` (${local.reason})` : ''}`);
    emitPhase('local-config', 'ok', local.written ? 'workspace.local.json written' : 'baseline kept');

    throwIfAborted();
    emitPhase('sync', 'start');
    sync = await runSync(plan);
    emit('action', `sync tracked=${sync.writtenFiles} local=${sync.writtenLocalFiles} mounts=${sync.changedMounts}`);
    emitPhase('sync', 'ok', `${sync.writtenFiles} files, ${sync.changedMounts} mounts`);

    emitPhase('verify', 'start');
    if (verifyMode === 'none') {
      verification = { ok: true, mode: 'none', checks: [] };
      emit('info', 'verification=ok');
      emitPhase('verify', 'skip', 'disabled');
    } else {
      verification = await verifyInstall(plan, { mode: verifyMode, localConfigWritten: local.written, signal });
      throwIfAborted();
      emit('info', `verification=${verification.ok ? 'ok' : 'failed'}`);
      for (const entry of verification.checks) {
        emit('info', `check ${entry.ok ? 'PASS' : 'FAIL'} ${entry.name}${entry.detail ? ` (${entry.detail})` : ''}`);
        emitCheck(entry);
      }
      emitPhase('verify', verification.ok ? 'ok' : 'fail', `${verification.checks.length} checks`);
    }

    throwIfAborted();
    if (plan.globalConfig) {
      emitPhase('global-config', 'start');
      globalResult = await ensureGlobalConfig(plan);
      emit(
        'info',
        `globalConfig=${globalResult.created ? 'created' : 'skipped'} path=${globalResult.path}${globalResult.reason ? ` reason=${globalResult.reason}` : ''}`
      );
      emitPhase('global-config', 'ok', globalResult.created ? 'created' : 'kept');
    } else {
      emitPhase('global-config', 'skip', 'not requested');
    }

    if (plan.wire) {
      emitPhase('wire', 'start');
      const preview = summarizeWire(await previewWire(plan));
      emit('info', `wirePreview ok=${preview.ok} actions=${preview.actions.length}`);
      let shouldApply = Boolean(yes);
      if (confirmWire) {
        shouldApply = preview.ok && Boolean(await confirmWire(preview));
      }
      if (shouldApply && preview.ok) {
        wireResult = summarizeWire(await applyWire(plan));
        emit('info', `wire=${wireResult.ok ? 'applied' : 'failed'} actions=${wireResult.actions.length}`);
        emitPhase('wire', wireResult.ok ? 'ok' : 'fail', `${wireResult.actions.length} targets`);
      } else {
        wireResult = preview;
        if (preview.ok === false) emit('warn', 'global wire conflicts prevented installation');
        emitPhase('wire', preview.ok ? 'skip' : 'fail', preview.ok ? 'not applied' : 'conflict');
      }
    } else {
      emitPhase('wire', 'skip', 'not requested');
    }

    throwIfAborted();
    if (plan.linkCli) {
      emitPhase('link', 'start');
      try {
        await requireCliLinkAvailable(checkCliLink, { signal });
        linkResult = await (linkCliRunner ?? linkWorkspaceCli)(plan, { signal });
      } catch (error) {
        if (error.code !== 'CLI_LINK_UNAVAILABLE') throw error;
        linkResult = { ok: false, command: 'npm link', output: error.message };
      }
      throwIfAborted();
      emit('info', `linkCli=${linkResult.ok ? 'ok' : 'failed'} command=${linkResult.command}`);
      if (linkResult.output) emit('warn', linkResult.output);
      emitPhase('link', linkResult.ok ? 'ok' : 'fail', linkResult.command);
    } else {
      emitPhase('link', 'skip', 'not requested');
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emit('error', message);
    const logs = await logger.flush({ writeDestination: Boolean(copy) });
    const wrapped = err instanceof Error ? err : new Error(message);
    wrapped.logs = logs;
    throw wrapped;
  }

  const logs = await logger.flush();
  const ok = Boolean(verification?.ok)
    && (wireResult ? wireResult.ok : true)
    && (linkResult ? linkResult.ok : true);

  return {
    ok,
    applied: true,
    dest: plan.dest,
    name: plan.name,
    version: plan.version,
    harnesses: plan.harnesses,
    localConfig: {
      written: Boolean(local.written),
      path: local.path ?? null,
      reason: local.reason ?? null
    },
    modules: plan.modules.map((module) => ({ id: module.id, enabled: module.enabled })),
    baselineStandards: plan.baselineStandards,
    payload: { total: plan.payloadTotal, copied: copy.copied, skipped: copy.skipped },
    sync: {
      writtenFiles: sync.writtenFiles,
      writtenLocalFiles: sync.writtenLocalFiles,
      changedMounts: sync.changedMounts
    },
    verification,
    globalConfig: globalResult,
    wire: wireResult,
    linkCli: linkResult,
    logs,
    warnings: [
      ...plan.warnings,
      ...(globalResult && globalResult.created === false
        ? [`Global config was not created: ${globalResult.reason}`]
        : [])
    ]
  };
}
