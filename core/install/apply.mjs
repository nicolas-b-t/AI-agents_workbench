import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ensureWithinRoot,
  exists,
  readTextLF,
  writePrivateJsonLF
} from '../lib/fs-utils.mjs';
import { LAYOUT_MARKER } from '../lib/workspace-paths.mjs';
import { requireEmptyDestination } from './plan.mjs';
import { syncWorkspace } from '../compiler/index.mjs';
import { initConfigFile, resolveGlobalConfigPath } from '../config/index.mjs';
import { applyGlobalWire } from '../wire/index.mjs';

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
  for (const folder of ['projects', 'skills', 'mcp', 'resources/repos', 'resources/overrides', 'resources/knowledge/files']) {
    await fs.mkdir(ensureWithinRoot(plan.dest, folder), { recursive: true });
  }
  for (const [source, target] of [
    ['core/install/operator/README.md', 'README.md'],
    ['core/install/operator/AGENTS.md', 'AGENTS.md'],
    ['core/install/operator/workbench.gitignore', '.gitignore'],
    ['CLAUDE.md', 'CLAUDE.md'],
    ['core/install/operator/servers.example.json', 'mcp/servers.example.json'],
    ['my-knowledge/catalog.example.json', 'resources/knowledge/catalog.example.json']
  ]) {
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

export async function linkWorkspaceCli(plan) {
  const result = process.platform === 'win32'
    ? spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', 'npm link'], {
        cwd: plan.systemRoot,
        encoding: 'utf8',
        timeout: 120000,
        windowsHide: true
      })
    : spawnSync('npm', ['link'], {
        cwd: plan.systemRoot,
        encoding: 'utf8',
        timeout: 120000,
        windowsHide: true
      });
  if (result.error) {
    return { ok: false, command: 'npm link', output: result.error.message };
  }
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
  return {
    ok: result.status === 0,
    command: 'npm link',
    output: output.slice(-2000)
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
