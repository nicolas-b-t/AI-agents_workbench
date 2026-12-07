import {
  applyWire,
  copyPayload,
  ensureGlobalConfig,
  linkWorkspaceCli,
  previewWire,
  runSync,
  summarizeWire,
  writeLocalConfig
} from './apply.mjs';
import { createInstallLogger } from './log.mjs';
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

/**
 * Apply a prepared installation plan. The CLI and the visual installer call
 * this function, so both paths run the same copy, sync, verify, wire, and link
 * steps. The reporter receives structured events for progress display.
 */
export async function runInstall(plan, options = {}, reporter = SILENT_REPORTER) {
  const {
    verifyMode = 'full',
    yes = false,
    linkCliRunner,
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

  let copy;
  let local;
  let sync;
  let verification;
  let globalResult = null;
  let wireResult = null;
  let linkResult = null;

  try {
    throwIfAborted();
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
      linkResult = await (linkCliRunner ?? linkWorkspaceCli)(plan, { signal });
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
