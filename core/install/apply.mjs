import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ensureWithinRoot,
  exists,
  readTextLF,
  writePrivateJsonLF,
  writeTextLF
} from '../lib/fs-utils.mjs';
import { syncWorkspace } from '../compiler/index.mjs';
import { initConfigFile, resolveGlobalConfigPath } from '../config/index.mjs';
import { applyGlobalWire } from '../wire/index.mjs';

export async function copyPayload(plan) {
  let copied = 0;
  let skipped = 0;

  for (const file of plan.payload) {
    const target = ensureWithinRoot(plan.dest, file.relPath);
    if (await exists(target)) {
      if (plan.merge) {
        skipped += 1;
        continue;
      }
      throw new Error(`Destination file already exists: ${file.relPath}`);
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    if (file.text) {
      await writeTextLF(target, await readTextLF(file.absPath));
    } else {
      await fs.copyFile(file.absPath, target);
    }
    copied += 1;
  }

  return { copied, skipped };
}

export async function writeLocalConfig(plan) {
  if (!plan.localConfig) return { written: false, reason: 'baseline selection' };
  const target = ensureWithinRoot(plan.dest, 'workspace.local.json');
  if (await exists(target)) {
    return { written: false, path: target, reason: 'workspace.local.json already exists' };
  }
  await writePrivateJsonLF(target, plan.localConfig);
  return { written: true, path: target };
}

export async function runSync(plan) {
  const previous = process.env.AIW_IGNORE_GLOBAL_CONFIG;
  process.env.AIW_IGNORE_GLOBAL_CONFIG = '1';
  try {
    return await syncWorkspace(plan.dest, { copyLinks: plan.copyLinks });
  } finally {
    if (previous === undefined) delete process.env.AIW_IGNORE_GLOBAL_CONFIG;
    else process.env.AIW_IGNORE_GLOBAL_CONFIG = previous;
  }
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
