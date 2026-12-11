import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_IGNORE_DIRS, ensureWithinRoot, exists, readJson, readTextLF, toPosix, writeJsonLF } from '../lib/fs-utils.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import {
  inspectManagedTarget,
  lstatIfPresent,
  matchesLinkTarget,
  reconcileManagedTarget,
  removeManagedTarget,
  walkRelativeFiles
} from '../lib/link-utils.mjs';
import { scanSecretsInTarget } from '../security/scanner.mjs';
import { SYMLINK_HARNESSES } from '../harnesses/registry.mjs';

export const MANAGED_SKILLS_MANIFEST = '.aiw-managed-skills.json';

function mountPaths(workspaceRoot, systemRoot, enabledHarnesses = SYMLINK_HARNESSES) {
  return [
    path.join(workspaceRoot, '.agents', 'skills'),
    ...SYMLINK_HARNESSES.filter((h) => enabledHarnesses.includes(h)).map((h) => path.join(systemRoot, 'adapters', h, 'skills'))
  ];
}

async function readManifestEntries(manifestPath) {
  if (!(await exists(manifestPath))) return {};
  try {
    const entries = (await readJson(manifestPath))?.entries;
    if (entries && typeof entries === 'object') return entries;
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
  }
  return {};
}

async function matchesManagedLinkEntry(root, entry, resolvedTarget) {
  if (!['junction', 'symlink'].includes(entry?.mode) || typeof entry?.source !== 'string') {
    return false;
  }
  try {
    return await matchesLinkTarget(resolvedTarget, ensureWithinRoot(root, entry.source));
  } catch {
    return false;
  }
}

function entryCopyMarker(entry) {
  if (!Array.isArray(entry?.managedFiles)) return null;
  return { managed: true, managedFiles: entry.managedFiles };
}

export async function detachLegacyExternalSkillLinks(root, enabledHarnesses) {
  for (const mount of mountPaths(root, root, enabledHarnesses)) {
    if (!(await lstatIfPresent(mount))?.isDirectory()) continue;
    ensureWithinRoot(root, mount);
    const entries = await readManifestEntries(path.join(mount, MANAGED_SKILLS_MANIFEST));
    for (const [slug, entry] of Object.entries(entries)) {
      if (typeof entry?.source !== 'string' || !/^(sources|overrides)\//.test(entry.source)
        || slug !== path.basename(slug) || slug === '.' || slug === '..') continue;
      const target = path.join(mount, slug);
      const ownership = await inspectManagedTarget(target, {
        matchLink: (resolved) => matchesManagedLinkEntry(root, entry, resolved)
      });
      if (ownership.kind === 'link' && ownership.managed) {
        await removeManagedTarget(target, { ownership });
      }
    }
  }
}

async function loadCoreSkillDirs(root) {
  const skillsDir = path.join(root, 'skills');
  if (!(await exists(skillsDir))) return [];
  const entries = await fs.readdir(skillsDir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const list = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dirPath = path.join(skillsDir, entry.name);
    if (await exists(path.join(dirPath, 'SKILL.md'))) {
      list.push({ slug: entry.name, dirPath, origin: 'core' });
    }
  }
  return list;
}

async function ensureMountDirectory(mountDir, legacyCoreSkillsDir, check) {
  const ownership = await inspectManagedTarget(mountDir, { expectedSource: legacyCoreSkillsDir });
  if (ownership.kind === 'missing') {
    if (!check) await fs.mkdir(mountDir, { recursive: true });
    return false;
  }
  if (ownership.kind === 'link') {
    if (ownership.exactLink) {
      if (check) return true;
      await removeManagedTarget(mountDir, { ownership });
      await fs.mkdir(mountDir, { recursive: true });
      return false;
    }
    throw new Error(`Refusing to replace unmanaged symlink at mount path: ${mountDir}`);
  }
  if (ownership.kind !== 'directory') {
    throw new Error(`Expected directory at mount path: ${mountDir}`);
  }
  return false;
}

async function projectMountDir(mountDir, desiredSkills, { root, systemRoot, copy, platform, check = false }) {
  const legacyCoreSkillsDir = path.join(systemRoot, 'skills');
  ensureWithinRoot(root, path.dirname(mountDir));
  if (await ensureMountDirectory(mountDir, legacyCoreSkillsDir, check)) return;

  const manifestPath = path.join(mountDir, MANAGED_SKILLS_MANIFEST);
  const previousEntries = await readManifestEntries(manifestPath);

  const nextEntries = {};
  const desiredSlugs = new Set(desiredSkills.map((s) => s.slug));
  const projected = [];
  let changed = false;

  for (const skill of desiredSkills) {
    const targetPath = path.join(mountDir, skill.slug);
    const prevEntry = Object.hasOwn(previousEntries, skill.slug) ? previousEntries[skill.slug] : null;
    const ownership = await inspectManagedTarget(targetPath, {
      expectedSource: skill.dirPath,
      matchLink: (resolved) => matchesManagedLinkEntry(root, prevEntry, resolved),
      readCopyMarker: () => entryCopyMarker(prevEntry)
    });
    if (ownership.exists && !ownership.managed) {
      throw new Error(
        `Refusing to overwrite unmanaged skill in ${toPosix(path.relative(root, targetPath))}`
      );
    }

    const forceCopyFallback = Boolean(skill.snapshotPath)
      || (ownership.kind === 'copy' && prevEntry?.mode === 'copy-fallback');
    const sourceDir = (copy || forceCopyFallback) ? (skill.snapshotPath ?? skill.dirPath) : skill.dirPath;
    const res = await reconcileManagedTarget(targetPath, sourceDir, {
      ownership,
      copy,
      forceCopyFallback,
      check,
      platform
    });
    if (res.conflict) {
      throw new Error(
        `Refusing to replace managed skill copy containing user edits: ${toPosix(path.relative(root, targetPath))}`
      );
    }
    if (check) continue;

    changed ||= res.changed;
    nextEntries[skill.slug] = {
      origin: skill.origin,
      source: toPosix(path.relative(root, skill.dirPath)),
      mode: res.mode,
      ...(res.managedFiles ? { managedFiles: res.managedFiles } : {})
    };
    projected.push({
      slug: skill.slug,
      mode: res.mode,
      linkPath: targetPath,
      targetPath: skill.dirPath,
      ...(res.recoveryPath ? { recoveryPath: res.recoveryPath } : {})
    });
  }
  if (check) return;

  // Remove stale previously managed skills without touching user-owned skills
  for (const [oldSlug, oldEntry] of Object.entries(previousEntries)) {
    if (desiredSlugs.has(oldSlug)) continue;
    if (!oldSlug || oldSlug !== path.basename(oldSlug) || oldSlug === '.' || oldSlug === '..') continue;
    const oldTarget = ensureWithinRoot(mountDir, oldSlug);
    if (oldTarget === path.resolve(mountDir)) continue;

    const ownership = await inspectManagedTarget(oldTarget, {
      matchLink: (resolved) => matchesManagedLinkEntry(root, oldEntry, resolved),
      readCopyMarker: () => entryCopyMarker(oldEntry)
    });
    if (!ownership.managed) continue;
    const removal = await removeManagedTarget(oldTarget, { ownership });
    changed ||= removal.directoryRemoved || removal.removedFiles.length > 0;
  }

  const manifestChanged = await writeJsonLF(manifestPath, {
    schemaVersion: 'managed-skills/1',
    entries: nextEntries
  }, { ifChanged: true });

  return { mountDir: toPosix(path.relative(root, mountDir)), skills: projected, changed: changed || manifestChanged };
}

async function snapshotExternalSkill(root, stagingDir, skill, index) {
  const source = ensureWithinRoot(root, skill.dirPath);
  const snapshotPath = path.join(stagingDir, String(index));
  await fs.cp(source, snapshotPath, {
    recursive: true,
    filter: async (entry) => {
      const stat = await fs.lstat(entry);
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) {
        throw new Error(`Unsupported entry in external skill ${skill.slug}: ${path.relative(source, entry)}`);
      }
      return entry === source || !stat.isDirectory() || !DEFAULT_IGNORE_DIRS.has(path.basename(entry));
    }
  });
  if ((await walkRelativeFiles(snapshotPath)).some((file) => file.isSymlink)) {
    throw new Error(`External skill snapshot contains a symlink: ${skill.slug}`);
  }
  if (await readTextLF(path.join(snapshotPath, 'SKILL.md')) !== skill.raw
    || (skill.origin.startsWith('override:') && !(await lstatIfPresent(path.join(snapshotPath, 'UPSTREAM.md')))?.isFile())) {
    throw new Error(`External skill changed during sync: ${skill.slug}. Run sync again.`);
  }
  const { findings } = await scanSecretsInTarget(stagingDir, String(index));
  if (findings.length > 0) {
    throw new Error(`External skill failed snapshot validation: ${skill.slug} (${findings.map((f) => f.ruleId).join(', ')})`);
  }
  return { ...skill, snapshotPath };
}

export async function projectSkillLinks(projectRoot, {
  copy = false,
  platform = process.platform,
  externalSkills = [],
  enabledHarnesses,
  coreSkillSlugs = null,
  disableSkills = false
} = {}) {
  const { workspaceRoot: root, systemRoot, installed } = resolveWorkspacePaths(projectRoot);
  let desiredSkills = [];
  if (!disableSkills) {
    const coreSkills = await loadCoreSkillDirs(systemRoot);
    if (Array.isArray(coreSkillSlugs)) {
      const allowed = new Set(coreSkillSlugs);
      desiredSkills = coreSkills.filter((s) => allowed.has(s.slug));
    } else {
      desiredSkills = coreSkills;
    }
  }
  const tempRoot = externalSkills.length > 0 ? await fs.realpath(os.tmpdir()) : null;
  const stagingDir = tempRoot ? await fs.mkdtemp(path.join(tempRoot, 'aiw-approved-skills-')) : null;
  try {
    for (const [index, skill] of externalSkills.entries()) {
      desiredSkills.push(await snapshotExternalSkill(root, stagingDir, skill, index));
    }
    const mounts = mountPaths(root, systemRoot, enabledHarnesses).map((dir) => [dir, desiredSkills]);
    if (installed && enabledHarnesses?.includes('dsh')) {
      // DSH already has the system skills as generated presets.
      mounts.push([path.join(systemRoot, 'adapters', 'dsh', 'skills'), desiredSkills.filter((skill) => skill.snapshotPath)]);
    }
    const options = { root, systemRoot, copy, platform };
    for (const [mount, skills] of mounts) {
      await projectMountDir(mount, skills, { ...options, check: true });
    }
    const results = [];
    for (const [mount, skills] of mounts) {
      results.push(await projectMountDir(mount, skills, options));
    }
    return results;
  } finally {
    if (stagingDir) {
      const resolved = ensureWithinRoot(tempRoot, stagingDir);
      await fs.rm(resolved, { recursive: true, force: true });
    }
  }
}
