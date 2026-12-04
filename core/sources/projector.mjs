import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_IGNORE_DIRS, ensureWithinRoot, exists, readJson, readTextLF, toPosix, writeJsonLF } from '../lib/fs-utils.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import {
  applyManagedCopy,
  checkManagedCopy,
  createDirLink,
  hashFileSha256,
  inspectManagedCopy,
  normalizeComparePath,
  removeManagedCopy,
  replaceManagedCopyWithLink,
  walkRelativeFiles
} from '../lib/link-utils.mjs';
import { scanSecretsInTarget } from '../security/scanner.mjs';

export const MANAGED_SKILLS_MANIFEST = '.aiw-managed-skills.json';
const SYMLINK_HARNESSES = ['antigravity', 'claude-code', 'codex', 'opencode', 'chatgpt'];

function mountPaths(workspaceRoot, systemRoot, enabledHarnesses = SYMLINK_HARNESSES) {
  return [
    path.join(workspaceRoot, '.agents', 'skills'),
    ...SYMLINK_HARNESSES.filter((h) => enabledHarnesses.includes(h)).map((h) => path.join(systemRoot, 'adapters', h, 'skills'))
  ];
}

async function lstatIfPresent(file) {
  try {
    return await fs.lstat(file);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

async function readLinkTarget(file) {
  const raw = await fs.readlink(file);
  const clean = String(raw).replace(/^\\\\\?\\/, '').replace(/^\\\?\?\\/, '');
  return normalizeComparePath(path.resolve(path.dirname(file), clean));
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

export async function detachLegacyExternalSkillLinks(root, enabledHarnesses) {
  for (const mount of mountPaths(root, root, enabledHarnesses)) {
    if (!(await lstatIfPresent(mount))?.isDirectory()) continue;
    ensureWithinRoot(root, mount);
    const entries = await readManifestEntries(path.join(mount, MANAGED_SKILLS_MANIFEST));
    for (const [slug, entry] of Object.entries(entries)) {
      const source = entry?.source;
      if (!['junction', 'symlink'].includes(entry?.mode) || typeof source !== 'string'
        || !/^(sources|overrides)\//.test(source) || slug !== path.basename(slug)
        || slug === '.' || slug === '..') continue;
      const target = path.join(mount, slug);
      const expected = normalizeComparePath(ensureWithinRoot(root, source));
      if ((await lstatIfPresent(target))?.isSymbolicLink() && await readLinkTarget(target) === expected) {
        await fs.unlink(target);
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
  const stat = await lstatIfPresent(mountDir);
  if (!stat) {
    if (!check) await fs.mkdir(mountDir, { recursive: true });
    return false;
  }

  if (stat.isSymbolicLink()) {
    if (await readLinkTarget(mountDir) === normalizeComparePath(legacyCoreSkillsDir)) {
      if (check) return true;
      await fs.unlink(mountDir);
      await fs.mkdir(mountDir, { recursive: true });
      return false;
    }
    throw new Error(`Refusing to replace unmanaged symlink at mount path: ${mountDir}`);
  }

  if (!stat.isDirectory()) {
    throw new Error(`Expected directory at mount path: ${mountDir}`);
  }
  return false;
}

async function readSkillInventory(dirPath) {
  const walked = await walkRelativeFiles(dirPath);
  const files = [];
  for (const f of walked) {
    if (f.isSymlink) continue;
    files.push({
      path: f.relPath,
      sha256: await hashFileSha256(f.absPath)
    });
  }
  return files;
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
    const stat = await lstatIfPresent(targetPath);
    const isLink = stat?.isSymbolicLink();
    const target = isLink ? await readLinkTarget(targetPath) : null;
    const correctLink = isLink && target === normalizeComparePath(skill.dirPath);
    const isManagedLink = isLink && (
      correctLink
      || (['junction', 'symlink'].includes(prevEntry?.mode) && typeof prevEntry.source === 'string'
        && target === normalizeComparePath(path.resolve(root, prevEntry.source)))
    );
    const isManagedCopy = stat?.isDirectory() && Array.isArray(prevEntry?.managedFiles);
    const isManaged = isManagedLink || isManagedCopy;
    if (stat && !isManaged) {
      throw new Error(
        `Refusing to overwrite unmanaged skill in ${toPosix(path.relative(root, targetPath))}`
      );
    }

    const keepFallback = !copy && !skill.snapshotPath && isManagedCopy && prevEntry.mode === 'copy-fallback';
    if (copy || skill.snapshotPath || keepFallback) {
      const sourceDir = skill.snapshotPath ?? skill.dirPath;
      const options = { previousManagedFiles: prevEntry?.managedFiles || [] };
      if (check) {
        if (!isLink) await checkManagedCopy(targetPath, sourceDir, options);
        continue;
      }
      if (isLink) await fs.unlink(targetPath);
      const copyRes = await applyManagedCopy(targetPath, sourceDir, options);
      const mode = keepFallback ? 'copy-fallback' : 'copy';
      changed ||= Boolean(isLink || copyRes.changed);
      nextEntries[skill.slug] = {
        origin: skill.origin,
        source: toPosix(path.relative(root, skill.dirPath)),
        mode,
        managedFiles: copyRes.managedFiles
      };
      projected.push({ slug: skill.slug, mode, linkPath: targetPath, targetPath: skill.dirPath });
      continue;
    }

    let conversion;
    if (isManagedCopy) {
      const options = { managedFiles: prevEntry.managedFiles, platform };
      conversion = check
        ? await inspectManagedCopy(targetPath, options)
        : await replaceManagedCopyWithLink(targetPath, skill.dirPath, options);
      if (conversion.preservedFiles.length > 0) {
        throw new Error(
          `Refusing to replace managed skill copy containing user edits: ${toPosix(path.relative(root, targetPath))}`
        );
      }
    }
    if (check) continue;
    let linkRes;
    if (correctLink) {
      const mode = platform === 'win32' ? 'junction' : 'symlink';
      linkRes = { mode, linkPath: targetPath, targetPath: skill.dirPath };
    } else {
      linkRes = conversion?.link ?? await createDirLink(targetPath, skill.dirPath, {
        platform,
        replaceExisting: isManagedLink
      });
      changed = true;
    }
    const managedFiles = linkRes.mode === 'copy-fallback'
      ? await readSkillInventory(targetPath)
      : undefined;

    nextEntries[skill.slug] = {
      origin: skill.origin,
      source: toPosix(path.relative(root, skill.dirPath)),
      mode: linkRes.mode,
      ...(managedFiles ? { managedFiles } : {})
    };
    projected.push({
      slug: skill.slug,
      ...linkRes,
      ...(conversion?.recoveryPath ? { recoveryPath: conversion.recoveryPath } : {})
    });
  }
  if (check) return;

  // Remove stale previously managed skills without touching user-owned skills
  for (const [oldSlug, oldEntry] of Object.entries(previousEntries)) {
    if (desiredSlugs.has(oldSlug)) continue;
    if (oldSlug !== path.basename(oldSlug) || oldSlug === '.' || oldSlug === '..') continue;
    const oldTarget = path.join(mountDir, oldSlug);
    const stat = await lstatIfPresent(oldTarget);
    if (!stat) continue;

    if (stat.isSymbolicLink() && ['junction', 'symlink'].includes(oldEntry?.mode)
      && typeof oldEntry.source === 'string'
      && await readLinkTarget(oldTarget) === normalizeComparePath(path.resolve(root, oldEntry.source))) {
      await fs.unlink(oldTarget);
      changed = true;
    } else if (stat.isDirectory() && Array.isArray(oldEntry?.managedFiles)) {
      const removal = await removeManagedCopy(oldTarget, { managedFiles: oldEntry.managedFiles });
      changed ||= removal.directoryRemoved || removal.removedFiles.length > 0;
    }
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
