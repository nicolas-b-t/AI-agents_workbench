import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { exists, readJson, writeJsonLF } from '../lib/fs-utils.mjs';
import {
  applyManagedCopy,
  createDirLink,
  hashFileSha256,
  normalizeComparePath,
  removeManagedCopy,
  replaceManagedCopyWithLink,
  walkRelativeFiles
} from '../lib/link-utils.mjs';
import { loadEffectiveConfig } from '../config/index.mjs';
import { filterByIncludeExclude } from '../modules/registry.mjs';

export const MANAGED_MARKER_FILE = '.aiw-managed-wire.json';

export function resolveUserConfigDirs(homeDir = os.homedir()) {
  return {
    antigravity: path.join(homeDir, '.gemini', 'antigravity'),
    'claude-code': path.join(homeDir, '.claude'),
    codex: path.join(homeDir, '.codex'),
    opencode: path.join(homeDir, '.config', 'opencode'),
    dsh: path.join(homeDir, '.dsh'),
    chatgpt: path.join(homeDir, '.agents')
  };
}

export async function inspectDestinationOwnership(destPath, expectedSource) {
  let stat;
  try {
    stat = await fs.lstat(destPath);
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { exists: false, managed: false, kind: 'missing', managedFiles: null };
    }
    throw err;
  }

  if (stat.isSymbolicLink()) {
    const rawTarget = await fs.readlink(destPath);
    const cleanedTarget = String(rawTarget).replace(/^\\\\\?\\/, '').replace(/^\\\?\?\\/, '');
    const resolvedTarget = path.resolve(path.dirname(destPath), cleanedTarget);
    return {
      exists: true,
      managed: normalizeComparePath(resolvedTarget) === normalizeComparePath(expectedSource),
      kind: 'link',
      linkTarget: resolvedTarget,
      managedFiles: null
    };
  }

  if (stat.isDirectory()) {
    const markerPath = path.join(destPath, MANAGED_MARKER_FILE);
    try {
      const marker = await readJson(markerPath);
      const isManaged = marker?.managedBy === 'ai-agents_workbench'
        && typeof marker?.source === 'string'
        && normalizeComparePath(marker.source) === normalizeComparePath(expectedSource);
      return {
        exists: true,
        managed: Boolean(isManaged),
        kind: isManaged ? 'copy' : 'directory',
        managedFiles: Array.isArray(marker?.managedFiles) ? marker.managedFiles : null
      };
    } catch {
      return { exists: true, managed: false, kind: 'directory', managedFiles: null };
    }
  }

  return { exists: true, managed: false, kind: 'file', managedFiles: null };
}

export async function planGlobalWire(projectRoot, {
  homeDir = os.homedir(),
  harnesses,
  unwire = false,
  globalConfigPath
} = {}) {
  const { workspaceRoot: root, systemRoot } = resolveWorkspacePaths(projectRoot);
  const sourceSkills = path.join(systemRoot, 'skills');
  const targets = resolveUserConfigDirs(homeDir);
  const effective = unwire ? null : await loadEffectiveConfig(root, { globalConfigPath, homeDir });
  const selected = harnesses && harnesses.length > 0
    ? harnesses
    : (unwire ? Object.keys(targets) : effective.effectiveHarnesses);
  const actions = [];

  async function addDestination(harness, source, destination, managedOnly = false) {
    const ownership = await inspectDestinationOwnership(destination, source);
    if (managedOnly && !ownership.managed) return;
    actions.push({
      harness,
      source,
      destination,
      existsDest: await exists(path.dirname(destination)),
      destinationExists: ownership.exists,
      managed: ownership.managed,
      destinationKind: ownership.kind,
      managedFiles: ownership.managedFiles,
      conflict: ownership.exists && !ownership.managed
    });
  }

  for (const harness of selected) {
    const baseDir = targets[harness];
    if (!baseDir) continue;
    const bundled = path.join(baseDir, 'skills-ai-agents_workbench');
    if (harness !== 'codex') {
      await addDestination(harness, sourceSkills, bundled);
      continue;
    }

    const userAgents = path.join(homeDir, '.agents');
    const userSkills = path.join(userAgents, 'skills');
    let blocked;
    for (const dir of [userAgents, userSkills]) {
      try {
        if (!(await fs.lstat(dir)).isDirectory()) {
          blocked = dir;
          break;
        }
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
      }
    }
    if (blocked) {
      actions.push({
        harness,
        source: sourceSkills,
        destination: userSkills,
        destinationExists: true,
        managed: false,
        conflict: true,
        reason: `Codex skill root must be a real directory: ${blocked}`
      });
    } else if (unwire) {
      // Inspect installed names so removed upstream skills can also be unwired.
      const installed = await exists(userSkills) ? await fs.readdir(userSkills) : [];
      for (const name of installed.sort()) {
        await addDestination(harness, path.join(sourceSkills, name), path.join(userSkills, name), true);
      }
    } else {
      const skills = await fs.readdir(sourceSkills, { withFileTypes: true });
      const skillDirs = skills
        .filter((s) => s.isDirectory())
        .sort((a, b) => a.name.localeCompare(b.name));
      const filtered = effective ? filterByIncludeExclude(skillDirs, (s) => s.name, effective.modules.skills) : skillDirs;
      for (const skill of filtered) {
        const source = path.join(sourceSkills, skill.name);
        if (await exists(path.join(source, 'SKILL.md'))) {
          await addDestination(harness, source, path.join(userSkills, skill.name));
        }
      }
    }
    if (unwire) await addDestination(harness, sourceSkills, bundled, true);
  }

  return actions;
}

async function collectCopyInventory(dirPath) {
  const walked = await walkRelativeFiles(dirPath);
  const files = [];
  for (const f of walked) {
    if (f.relPath === MANAGED_MARKER_FILE || f.isSymlink) continue;
    files.push({
      path: f.relPath,
      sha256: await hashFileSha256(f.absPath)
    });
  }
  return files;
}

export async function applyGlobalWire(projectRoot, {
  homeDir = os.homedir(),
  harnesses,
  dryRun = true,
  copy = false,
  globalConfigPath
} = {}) {
  const effective = await loadEffectiveConfig(path.resolve(projectRoot), { globalConfigPath, homeDir });
  if (effective.modules.skills.enabled === false) {
    return {
      ok: false,
      dryRun,
      actions: [],
      reason: 'Module "skills" is disabled in effective configuration'
    };
  }
  const plan = await planGlobalWire(projectRoot, { homeDir, harnesses, globalConfigPath });
  const results = [];

  for (const item of plan) {
    if (dryRun) {
      results.push({
        ...item,
        applied: false,
        mode: item.conflict ? 'dry-run-conflict' : 'dry-run'
      });
      continue;
    }

    if (item.conflict) {
      results.push({
        ...item,
        applied: false,
        conflict: true,
        mode: 'conflict',
        reason: item.reason ?? 'Destination already exists and is not managed by ai-agents_workbench'
      });
      continue;
    }

    await fs.mkdir(path.dirname(item.destination), { recursive: true });

    if (copy) {
      if (item.destinationKind === 'link') {
        await fs.unlink(item.destination);
      }
      try {
        const copyRes = await applyManagedCopy(item.destination, item.source, {
          previousManagedFiles: item.managedFiles || [],
          markerFilename: MANAGED_MARKER_FILE
        });
        await writeJsonLF(path.join(item.destination, MANAGED_MARKER_FILE), {
          managedBy: 'ai-agents_workbench',
          harness: item.harness,
          source: path.resolve(item.source),
          mode: 'copy',
          managedFiles: copyRes.managedFiles
        });
        results.push({
          ...item,
          applied: true,
          conflict: false,
          mode: 'copy'
        });
      } catch (err) {
        results.push({
          ...item,
          applied: false,
          conflict: true,
          mode: 'conflict',
          reason: err instanceof Error ? err.message : String(err)
        });
      }
      continue;
    }

    let conversion;
    if (item.destinationKind === 'copy') {
      if (!Array.isArray(item.managedFiles)) {
        results.push({
          ...item,
          applied: false,
          conflict: true,
          mode: 'conflict',
          reason: 'Managed copy marker missing file inventory; refusing recursive delete'
        });
        continue;
      }
      conversion = await replaceManagedCopyWithLink(item.destination, item.source, {
        managedFiles: item.managedFiles,
        markerFilename: MANAGED_MARKER_FILE
      });
      if (conversion.preservedFiles.length > 0) {
        results.push({
          ...item,
          applied: false,
          conflict: true,
          mode: 'conflict',
          preservedFiles: conversion.preservedFiles,
          reason: 'Cannot replace managed copy with symlink while user-added or modified files exist'
        });
        continue;
      }
    }

    const linkRes = conversion?.link ?? await createDirLink(item.destination, item.source, {
      copy: false,
      replaceExisting: item.destinationKind === 'link'
    });

    if (linkRes.mode === 'copy-fallback') {
      const managedFiles = await collectCopyInventory(item.destination);
      await writeJsonLF(path.join(item.destination, MANAGED_MARKER_FILE), {
        managedBy: 'ai-agents_workbench',
        harness: item.harness,
        source: path.resolve(item.source),
        mode: linkRes.mode,
        managedFiles
      });
    }

    results.push({
      ...item,
      applied: true,
      conflict: false,
      mode: linkRes.mode,
      ...(conversion?.recoveryPath ? { recoveryPath: conversion.recoveryPath } : {})
    });
  }

  return {
    ok: !results.some((r) => r.conflict),
    dryRun,
    actions: results
  };
}

export async function unwireGlobalWire(projectRoot, {
  homeDir = os.homedir(),
  harnesses,
  dryRun = false,
  globalConfigPath
} = {}) {
  const plan = await planGlobalWire(projectRoot, { homeDir, harnesses, unwire: true, globalConfigPath });
  const results = [];

  for (const item of plan) {
    if (!item.destinationExists) {
      results.push({
        ...item,
        removed: false,
        conflict: false,
        status: 'not-installed'
      });
      continue;
    }

    if (!item.managed) {
      results.push({
        ...item,
        removed: false,
        conflict: true,
        status: 'conflict',
        reason: item.reason ?? 'Refusing to remove unmanaged destination not owned by ai-agents_workbench'
      });
      continue;
    }

    if (dryRun) {
      results.push({
        ...item,
        removed: false,
        conflict: false,
        status: 'dry-run-remove'
      });
      continue;
    }

    if (item.destinationKind === 'link') {
      await fs.unlink(item.destination);
      results.push({
        ...item,
        removed: true,
        conflict: false,
        status: 'removed',
        removedKind: 'link',
        preservedFiles: [],
        directoryRemoved: true
      });
      continue;
    }

    if (item.destinationKind === 'copy') {
      if (!Array.isArray(item.managedFiles)) {
        results.push({
          ...item,
          removed: false,
          conflict: true,
          status: 'conflict',
          reason: 'Managed copy marker missing file inventory; refusing recursive delete'
        });
        continue;
      }
      const res = await removeManagedCopy(item.destination, {
        managedFiles: item.managedFiles,
        markerFilename: MANAGED_MARKER_FILE
      });
      results.push({
        ...item,
        removed: true,
        conflict: false,
        status: res.preservedFiles.length > 0 ? 'removed-partial' : 'removed',
        removedKind: 'copy',
        preservedFiles: res.preservedFiles,
        directoryRemoved: res.directoryRemoved
      });
    }
  }

  return {
    ok: !results.some((r) => r.conflict),
    dryRun,
    unwire: true,
    actions: results
  };
}
