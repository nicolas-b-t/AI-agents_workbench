import path from 'node:path';
import { TARGET_HARNESSES } from '../compiler/capabilities.mjs';
import { detectAll, installGit, manualHarnessHint } from './detect.mjs';
import { createPrompt } from './prompt.mjs';
import { buildInstallPlan, defaultDestination } from './plan.mjs';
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

const SILENT = Object.freeze({
  line() {},
  step() {},
  info() {},
  success() {},
  warn() {},
  fail() {},
  review() {}
});

function summarizePlan(plan) {
  return {
    dest: plan.dest,
    name: plan.name,
    version: plan.version,
    harnesses: plan.harnesses,
    localConfig: Boolean(plan.localConfig),
    modules: plan.modules.map((module) => module.id),
    baselineStandards: plan.baselineStandards,
    payloadTotal: plan.payloadTotal,
    skippedCount: plan.skippedCount,
    wire: plan.wire,
    wireCopy: plan.wireCopy,
    globalConfig: plan.globalConfig,
    linkCli: plan.linkCli,
    warnings: plan.warnings
  };
}

function normalizeVerifyMode(value) {
  const mode = value ?? 'full';
  if (!['full', 'basic', 'none'].includes(mode)) {
    throw new Error(`Unknown verification mode "${mode}"; expected full, basic, or none`);
  }
  return mode;
}

async function maybeInstallGit(ui, detection, options, interactive) {
  if (detection.git.installed) return { git: detection.git, attempted: null };

  const packageManager = detection.packageManager;
  let wantsInstall = Boolean(options.installDeps);
  if (!wantsInstall && interactive && packageManager) {
    wantsInstall = await ui.confirm({
      message: `Git is not installed. Install it with ${packageManager.id}?`,
      defaultValue: true
    });
  }

  if (wantsInstall && packageManager) {
    const result = await installGit({
      packageManager,
      dryRun: Boolean(options.dryRun),
      quiet: Boolean(options.json)
    });
    if (result.ok && !result.dryRun) {
      const refreshed = await detectAll({ homeDir: options.homeDir });
      return { git: refreshed.git, attempted: result };
    }
    return { git: detection.git, attempted: result };
  }

  if (!detection.git.installed) {
    ui.warn('Git is not installed. Install it manually if you want version control.');
  }
  return { git: detection.git, attempted: null };
}

export async function installWorkspace(sourceRoot, options = {}) {
  const source = path.resolve(sourceRoot);
  const interactive =
    !options.yes && !options.json && Boolean(process.stdin.isTTY) && Boolean(process.stdout.isTTY);
  const ui = options.json ? SILENT : createPrompt({ interactive });
  const verifyMode = normalizeVerifyMode(options.verify);
  const report = { ok: false, applied: false, source, warnings: [] };

  const detection = await detectAll({ homeDir: options.homeDir });
  report.detection = detection;
  if (!detection.node.ok) {
    throw new Error(`Node.js 22 or newer is required; found ${detection.node.version}`);
  }

  const gitResult = await maybeInstallGit(ui, detection, options, interactive);
  report.git = gitResult.git;
  if (gitResult.attempted) report.gitInstall = gitResult.attempted;

  const promptHarnesses = !options.harnesses && interactive;
  const promptDestination = !options.dest && interactive;
  const totalSteps = 2 + (promptHarnesses ? 1 : 0) + (promptDestination ? 1 : 0);
  let stepNumber = 1;

  let harnesses = options.harnesses;
  if (!harnesses) {
    const detected = detection.harnesses.filter((harness) => harness.detected).map((harness) => harness.id);
    const initial = detected.length > 0 ? detected : [...TARGET_HARNESSES];
    if (interactive) {
      ui.step(stepNumber++, totalSteps, 'Harnesses');
      harnesses = await ui.multiSelect({
        message: 'Which harnesses should use this workspace?',
        options: detection.harnesses.map((harness) => ({
          id: harness.id,
          label: harness.name,
          description: harness.configDirs.length
            ? `config: ${harness.configDirs.join(', ')}`
            : manualHarnessHint(harness.id),
          status: harness.detected ? 'detected' : 'not found'
        })),
        initial
      });
    } else {
      harnesses = [...TARGET_HARNESSES];
    }
  }

  let dest = options.dest;
  if (!dest && interactive) {
    ui.step(stepNumber++, totalSteps, 'Destination');
    dest = await ui.text({
      message: 'Installation folder',
      defaultValue: defaultDestination(source),
      validate: (value) => (value.trim() ? null : 'Enter a path.')
    });
  }

  let merge = Boolean(options.merge);
  let plan;
  for (;;) {
    try {
      plan = await buildInstallPlan(source, {
        dest,
        harnesses,
        copyLinks: Boolean(options.copyLinks),
        merge,
        wire: Boolean(options.wire),
        wireCopy: Boolean(options.wireCopy),
        globalConfig: Boolean(options.globalConfig),
        linkCli: options.linkCli === true,
        globalConfigPath: options.globalConfigPath,
        homeDir: options.homeDir
      });
      break;
    } catch (err) {
      if (err?.code === 'DEST_NOT_EMPTY' && interactive && !merge) {
        ui.warn(err.message);
        const wantsMerge = await ui.confirm({
          message: 'Add files to this folder without overwriting existing files?',
          defaultValue: false
        });
        if (wantsMerge) {
          merge = true;
          continue;
        }
      }
      throw err;
    }
  }

  let doGlobal = Boolean(options.globalConfig);
  let doWire = Boolean(options.wire);
  let doWireCopy = Boolean(options.wireCopy);
  let doLinkCli = options.linkCli === true;
  if (interactive) {
    ui.step(stepNumber++, totalSteps, 'Global options');
    doLinkCli = await ui.confirm({
      message: 'Make the installed workspace available as `aiw` globally?',
      defaultValue: options.linkCli !== false
    });
    doGlobal = await ui.confirm({
      message: 'Create the global config if it does not exist?',
      defaultValue: Boolean(options.globalConfig)
    });
    doWire = await ui.confirm({
      message: 'Wire skills into your home profile after install?',
      defaultValue: Boolean(options.wire)
    });
    if (doWire) {
      doWireCopy = await ui.confirm({
        message: 'Install copies instead of links?',
        defaultValue: Boolean(options.wireCopy)
      });
    }
  }
  plan.globalConfig = doGlobal;
  plan.wire = doWire;
  plan.wireCopy = doWireCopy;
  plan.linkCli = doLinkCli;

  if (interactive) {
    ui.step(stepNumber++, totalSteps, 'Review');
    ui.review([
      `Destination: ${plan.dest}`,
      `Harnesses: ${plan.harnesses.join(', ') || '(none)'}`,
      `Local override: ${plan.localConfig ? 'workspace.local.json' : 'baseline (no override)'}`,
      `Modules: ${plan.modules.map((module) => module.id).join(', ')} (baseline)`,
      `Standards: ${plan.baselineStandards.join(', ')} (fixed)`,
      `Payload: ${plan.payloadTotal} files`,
      `Global config: ${doGlobal ? 'create if missing' : 'no'}`,
      `Wire: ${doWire ? (doWireCopy ? 'copy' : 'link') : 'no'}`,
      `Global aiw link: ${doLinkCli ? 'yes (npm link)' : 'no'}`,
      `Verification: ${verifyMode === 'full' ? 'sync --check, audit --strict, tests' : verifyMode}`
    ]);
    const proceed = await ui.confirm({ message: 'Apply this installation?', defaultValue: true });
    if (!proceed) {
      return {
        ...report,
        ok: true,
        applied: false,
        cancelled: true,
        dest: plan.dest,
        plan: summarizePlan(plan)
      };
    }
  }

  const canApply = !options.dryRun && (Boolean(options.yes) || interactive);
  if (!canApply) {
    return {
      ...report,
      ok: true,
      applied: false,
      dest: plan.dest,
      harnesses: plan.harnesses,
      plan: summarizePlan(plan)
    };
  }

  const logger = createInstallLogger({ sourceRoot: source, dest: plan.dest });
  logger.info(`install start source=${source}`);
  logger.info(`destination=${plan.dest}`);
  logger.info(`harnesses=${plan.harnesses.join(',')}`);
  logger.info(`localConfig=${plan.localConfig ? 'workspace.local.json' : 'baseline'}`);
  logger.info(`verification=${verifyMode}`);

  let copy;
  let local;
  let sync;
  let verification;
  let globalResult = null;
  let wireResult = null;
  let linkResult = null;

  try {
    copy = await copyPayload(plan);
    logger.action(`copied=${copy.copied} skipped=${copy.skipped} total=${plan.payloadTotal}`);

    local = await writeLocalConfig(plan);
    plan.localConfigWritten = local.written;
    if (plan.localConfig && !local.written) {
      report.warnings.push(`Existing workspace.local.json kept: ${local.reason}`);
    }
    logger.info(`localConfigWritten=${local.written}${local.reason ? ` (${local.reason})` : ''}`);

    sync = await runSync(plan);
    logger.action(
      `sync tracked=${sync.writtenFiles} local=${sync.writtenLocalFiles} mounts=${sync.changedMounts}`
    );

    verification = verifyMode === 'none'
      ? { ok: true, mode: 'none', checks: [] }
      : await verifyInstall(plan, { mode: verifyMode });
    logger.info(`verification=${verification.ok ? 'ok' : 'failed'}`);
    for (const check of verification.checks) {
      logger.info(`check ${check.ok ? 'PASS' : 'FAIL'} ${check.name}${check.detail ? ` (${check.detail})` : ''}`);
    }

    if (doGlobal) {
      globalResult = await ensureGlobalConfig(plan);
      logger.info(
        `globalConfig=${globalResult.created ? 'created' : 'skipped'} path=${globalResult.path}${globalResult.reason ? ` reason=${globalResult.reason}` : ''}`
      );
    }

    if (doWire) {
      const preview = summarizeWire(await previewWire(plan));
      logger.info(`wirePreview ok=${preview.ok} actions=${preview.actions.length}`);
      let shouldApply = Boolean(options.yes);
      if (interactive) {
        ui.line();
        ui.info('Global wire preview:');
        for (const action of preview.actions) {
          ui.info(
            `  ${action.harness}: ${action.destination}${action.conflict ? ' (conflict)' : ''}`
          );
        }
        shouldApply = preview.ok && (await ui.confirm({ message: 'Apply global wire now?', defaultValue: true }));
      }
      if (shouldApply && preview.ok) {
        wireResult = summarizeWire(await applyWire(plan));
        logger.info(`wire=${wireResult.ok ? 'applied' : 'failed'} actions=${wireResult.actions.length}`);
      } else {
        wireResult = preview;
        if (preview.ok === false) logger.warn('global wire conflicts prevented installation');
      }
    }

    if (doLinkCli) {
      linkResult = await (options.linkCliRunner ?? linkWorkspaceCli)(plan);
      logger.info(`linkCli=${linkResult.ok ? 'ok' : 'failed'} command=${linkResult.command}`);
      if (linkResult.output) logger.warn(linkResult.output);
      if (!linkResult.ok) {
        report.warnings.push(`Global aiw link failed: ${linkResult.output || linkResult.command}`);
      }
    }
  } catch (err) {
    logger.error(err instanceof Error ? err.message : String(err));
    await logger.flush();
    throw err;
  }

  const logs = await logger.flush();
  const ok = Boolean(verification?.ok)
    && (wireResult ? wireResult.ok : true)
    && (linkResult ? linkResult.ok : true);

  return {
    ...report,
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
