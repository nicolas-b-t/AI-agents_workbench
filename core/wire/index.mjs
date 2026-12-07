import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { exists, readJson, writeJsonLF } from '../lib/fs-utils.mjs';
import {
  inspectManagedTarget,
  lstatIfPresent,
  normalizeComparePath,
  reconcileManagedTarget,
  removeManagedTarget
} from '../lib/link-utils.mjs';
import { loadEffectiveConfig } from '../config/index.mjs';
import { filterByIncludeExclude } from '../modules/registry.mjs';
import { resolveHarnessWireDirs } from '../harnesses/registry.mjs';

export const MANAGED_MARKER_FILE = '.aiw-managed-wire.json';

async function readWireMarker(destPath, expectedSource) {
  try {
    const marker = await readJson(path.join(destPath, MANAGED_MARKER_FILE));
    const managed = marker?.managedBy === 'ai-agents_workbench'
      && typeof marker?.source === 'string'
      && normalizeComparePath(marker.source) === normalizeComparePath(expectedSource);
    return {
      managed,
      managedFiles: Array.isArray(marker?.managedFiles) ? marker.managedFiles : null
    };
  } catch {
    return null;
  }
}

export async function inspectDestinationOwnership(destPath, expectedSource) {
  return inspectManagedTarget(destPath, {
    expectedSource,
    readCopyMarker: (dir) => readWireMarker(dir, expectedSource)
  });
}

export async function planGlobalWire(projectRoot, {
  homeDir = os.homedir(),
  harnesses,
  unwire = false,
  globalConfigPath
} = {}) {
  const { workspaceRoot: root, systemRoot } = resolveWorkspacePaths(projectRoot);
  const sourceSkills = path.join(systemRoot, 'skills');
  const targets = resolveHarnessWireDirs(homeDir);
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
      ownership,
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
      const stat = await lstatIfPresent(dir);
      if (stat && !stat.isDirectory()) {
        blocked = dir;
        break;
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

export async function applyGlobalWire(projectRoot, {
  homeDir = os.homedir(),
  harnesses,
  dryRun = true,
  copy = false,
  platform = process.platform,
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

    let res;
    try {
      res = await reconcileManagedTarget(item.destination, item.source, {
        ownership: item.ownership,
        copy,
        platform,
        markerFilename: MANAGED_MARKER_FILE
      });
    } catch (err) {
      results.push({
        ...item,
        applied: false,
        conflict: true,
        mode: 'conflict',
        reason: err instanceof Error ? err.message : String(err)
      });
      continue;
    }

    if (res.conflict) {
      results.push({
        ...item,
        applied: false,
        conflict: true,
        mode: 'conflict',
        ...(res.preservedFiles?.length ? { preservedFiles: res.preservedFiles } : {}),
        reason: res.reason
      });
      continue;
    }

    if (res.mode === 'copy' || res.mode === 'copy-fallback') {
      await writeJsonLF(path.join(item.destination, MANAGED_MARKER_FILE), {
        managedBy: 'ai-agents_workbench',
        harness: item.harness,
        source: path.resolve(item.source),
        mode: res.mode,
        managedFiles: res.managedFiles
      });
    }

    results.push({
      ...item,
      applied: true,
      conflict: false,
      mode: res.mode,
      ...(res.recoveryPath ? { recoveryPath: res.recoveryPath } : {})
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

    const res = await removeManagedTarget(item.destination, {
      ownership: item.ownership,
      markerFilename: MANAGED_MARKER_FILE
    });
    if (res.conflict) {
      results.push({
        ...item,
        removed: false,
        conflict: true,
        status: 'conflict',
        reason: res.reason ?? 'Refusing to remove unmanaged destination not owned by ai-agents_workbench'
      });
      continue;
    }

    results.push({
      ...item,
      removed: res.removed,
      conflict: false,
      status: res.status,
      removedKind: res.removedKind,
      preservedFiles: res.preservedFiles ?? [],
      directoryRemoved: res.directoryRemoved
    });
  }

  return {
    ok: !results.some((r) => r.conflict),
    dryRun,
    unwire: true,
    actions: results
  };
}
