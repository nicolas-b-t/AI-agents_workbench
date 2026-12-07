import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { toPosix } from './fs-utils.mjs';

export function normalizeComparePath(p) {
  const cleaned = String(p).replace(/^\\\\\?\\/, '').replace(/^\\\?\?\\/, '');
  const resolved = path.resolve(cleaned);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export async function lstatIfPresent(filePath) {
  try {
    return await fs.lstat(filePath);
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }
}

export async function readResolvedLinkTarget(linkPath) {
  const raw = await fs.readlink(linkPath);
  const cleaned = String(raw).replace(/^\\\\\?\\/, '').replace(/^\\\?\?\\/, '');
  return normalizeComparePath(path.resolve(path.dirname(linkPath), cleaned));
}

export async function collectDirectoryInventory(dirPath, { excludeFiles = [] } = {}) {
  const excluded = new Set(excludeFiles);
  const walked = await walkRelativeFiles(dirPath);
  const files = [];
  for (const f of walked) {
    if (f.isSymlink || excluded.has(f.relPath)) continue;
    files.push({
      path: f.relPath,
      sha256: await hashFileSha256(f.absPath)
    });
  }
  return files;
}

export async function hashFileSha256(filePath) {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export async function walkRelativeFiles(rootDir) {
  const absRoot = path.resolve(rootDir);
  const results = [];

  async function visit(currentAbs, relPrefix) {
    let entries;
    try {
      entries = await fs.readdir(currentAbs, { withFileTypes: true });
    } catch (err) {
      if (err?.code === 'ENOENT') return;
      throw err;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const relPath = toPosix(relPrefix ? `${relPrefix}/${entry.name}` : entry.name);
      const absPath = path.join(currentAbs, entry.name);
      if (entry.isSymbolicLink()) {
        results.push({ relPath, absPath, isSymlink: true });
      } else if (entry.isDirectory()) {
        await visit(absPath, relPath);
      } else if (entry.isFile()) {
        results.push({ relPath, absPath, isSymlink: false });
      }
    }
  }

  await visit(absRoot, '');
  return results;
}

export async function pruneEmptyDirs(dirPath, { removeRootIfEmpty = false } = {}) {
  const absRoot = path.resolve(dirPath);

  async function visit(currentAbs, isRoot) {
    let entries;
    try {
      entries = await fs.readdir(currentAbs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.isSymbolicLink()) {
        await visit(path.join(currentAbs, entry.name), false);
      }
    }
    if (!isRoot || removeRootIfEmpty) {
      try {
        const remaining = await fs.readdir(currentAbs);
        if (remaining.length === 0) {
          await fs.rmdir(currentAbs);
        }
      } catch {
        // Ignore non-empty or already removed directory
      }
    }
  }

  await visit(absRoot, true);
}

async function planManagedCopy(destDir, sourceDir, { previousManagedFiles = [], markerFilename } = {}) {
  const absDest = path.resolve(destDir);
  const prevMap = new Map(previousManagedFiles.map((f) => [f.path, f.sha256]));
  if (!(await fs.stat(sourceDir)).isDirectory()) {
    throw new Error(`Expected a directory as source for managed copy: ${sourceDir}`);
  }
  const srcFiles = (await walkRelativeFiles(sourceDir)).filter((file) => file.relPath !== markerFilename);
  for (const file of srcFiles) {
    if (file.isSymlink) {
      throw new Error(`Refusing to copy symlink from managed source: ${file.relPath}`);
    }
  }
  const destStat = await lstatIfPresent(absDest);
  if (destStat && (destStat.isSymbolicLink() || !destStat.isDirectory())) {
    throw new Error(`Expected real directory at managed copy destination: ${absDest}`);
  }
  const currentHashes = new Map();

  for (const srcFile of srcFiles) {
    const destFile = path.join(absDest, srcFile.relPath);
    let ancestor = path.dirname(destFile);
    while (ancestor !== absDest) {
      try {
        const stat = await fs.lstat(ancestor);
        if (!stat.isDirectory()) {
          throw new Error(`Refusing to copy through a non-directory: ${toPosix(path.relative(absDest, ancestor))}`);
        }
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
      }
      ancestor = path.dirname(ancestor);
    }
    try {
      const stat = await fs.lstat(destFile);
      if (!prevMap.has(srcFile.relPath)) {
        throw new Error(`Refusing to overwrite unmanaged file: ${srcFile.relPath}`);
      }
      const recordedHash = prevMap.get(srcFile.relPath);
      if (!stat.isFile() || await hashFileSha256(destFile) !== recordedHash) {
        throw new Error(`Refusing to overwrite modified managed file: ${srcFile.relPath}`);
      }
      currentHashes.set(srcFile.relPath, recordedHash);
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
  }
  return { absDest, prevMap, srcFiles, currentHashes };
}

export async function checkManagedCopy(destDir, sourceDir, options) {
  await planManagedCopy(destDir, sourceDir, options);
}

export async function applyManagedCopy(destDir, sourceDir, options) {
  const { absDest, prevMap, srcFiles, currentHashes } = await planManagedCopy(destDir, sourceDir, options);
  const newManagedFiles = [];
  let changed = false;

  await fs.mkdir(absDest, { recursive: true });

  const incomingSet = new Set();
  for (const srcFile of srcFiles) {
    incomingSet.add(srcFile.relPath);
    const currentHash = currentHashes.get(srcFile.relPath);
    if (currentHash && currentHash === await hashFileSha256(srcFile.absPath)) {
      newManagedFiles.push({ path: srcFile.relPath, sha256: currentHash });
      continue;
    }
    const destFile = path.join(absDest, srcFile.relPath);
    await fs.mkdir(path.dirname(destFile), { recursive: true });
    await fs.copyFile(srcFile.absPath, destFile);
    const sha256 = await hashFileSha256(destFile);
    newManagedFiles.push({ path: srcFile.relPath, sha256 });
    changed = true;
  }

  const staleEntries = [...prevMap].filter(([file]) => !incomingSet.has(file));
  if (staleEntries.length > 0) {
    const { removedFiles } = await inspectManagedCopy(absDest, {
      managedFiles: staleEntries.map(([file, sha256]) => ({ path: file, sha256 }))
    });
    for (const file of removedFiles) await fs.unlink(path.join(absDest, file));
    if (removedFiles.length > 0) {
      changed = true;
      await pruneEmptyDirs(absDest, { removeRootIfEmpty: false });
    }
  }

  return { managedFiles: newManagedFiles, changed };
}

export async function inspectManagedCopy(destDir, {
  managedFiles = [],
  markerFilename
} = {}) {
  const absDest = path.resolve(destDir);
  const managedMap = new Map(managedFiles.map((f) => [f.path, f.sha256]));
  const currentFiles = await walkRelativeFiles(absDest);
  const removedFiles = [];
  const preservedFiles = [];

  for (const item of currentFiles) {
    if (markerFilename && item.relPath === markerFilename) continue;
    if (item.isSymlink) {
      preservedFiles.push(item.relPath);
      continue;
    }
    const recordedSha = managedMap.get(item.relPath);
    if (recordedSha && (await hashFileSha256(item.absPath)) === recordedSha) {
      removedFiles.push(item.relPath);
    } else {
      preservedFiles.push(item.relPath);
    }
  }
  return { removedFiles, preservedFiles };
}

export async function removeManagedCopy(destDir, { managedFiles = [], markerFilename } = {}) {
  const absDest = path.resolve(destDir);
  const { removedFiles, preservedFiles } = await inspectManagedCopy(absDest, { managedFiles, markerFilename });
  for (const file of removedFiles) await fs.unlink(path.join(absDest, file));
  if (markerFilename) {
    try {
      await fs.unlink(path.join(absDest, markerFilename));
    } catch (err) {
      if (!err || err.code !== 'ENOENT') throw err;
    }
  }

  await pruneEmptyDirs(absDest, { removeRootIfEmpty: true });

  let directoryRemoved = false;
  try {
    await fs.lstat(absDest);
  } catch (err) {
    if (err && err.code === 'ENOENT') directoryRemoved = true;
  }

  return { removedFiles, preservedFiles, directoryRemoved };
}

export async function replaceManagedCopyWithLink(destDir, sourceDir, {
  managedFiles = [],
  markerFilename,
  platform = process.platform
} = {}) {
  const dest = path.resolve(destDir);
  const options = { managedFiles, markerFilename };
  const { preservedFiles } = await inspectManagedCopy(dest, options);
  if (preservedFiles.length > 0) return { preservedFiles };

  const parent = path.dirname(dest);
  const temp = await fs.mkdtemp(path.join(parent, '.aiw-convert-'));
  const staged = path.join(temp, 'next');
  const backup = path.join(temp, 'previous');
  try {
    // Compute the relative target from the permanent parent.
    const link = await createDirLink(staged, sourceDir, { platform, linkParent: parent });
    const current = await inspectManagedCopy(dest, options);
    if (current.preservedFiles.length > 0) return { preservedFiles: current.preservedFiles };
    await fs.rename(dest, backup);
    try {
      await fs.rename(staged, dest);
    } catch (err) {
      try {
        await fs.rename(backup, dest);
      } catch (restoreError) {
        throw new AggregateError([err, restoreError], `Previous installation retained at ${backup}`);
      }
      throw err;
    }
    const oldCopy = await removeManagedCopy(backup, options);
    return {
      link: { ...link, linkPath: dest },
      preservedFiles: [],
      ...(oldCopy.directoryRemoved ? {} : { recoveryPath: backup })
    };
  } finally {
    await removeLinkOrDir(staged);
    try {
      await fs.rmdir(temp);
    } catch (err) {
      if (err?.code !== 'ENOTEMPTY') throw err;
    }
  }
}

export async function removeLinkOrDir(targetPath) {
  try {
    const stat = await fs.lstat(targetPath);
    if (stat.isSymbolicLink() || stat.isFile()) {
      await fs.unlink(targetPath);
    } else if (stat.isDirectory()) {
      await fs.rm(targetPath, { recursive: true, force: true });
    }
  } catch (err) {
    if (err && err.code !== 'ENOENT') throw err;
  }
}

export async function createDirLink(linkPath, targetPath, {
  copy = false,
  platform = process.platform,
  replaceExisting = false,
  linkParent = path.dirname(path.resolve(linkPath))
} = {}) {
  const absLink = path.resolve(linkPath);
  const absTarget = path.resolve(targetPath);

  if (!fsSync.existsSync(absTarget)) {
    throw new Error(`Link target does not exist: ${absTarget}`);
  }

  let linkExists = false;
  try {
    await fs.lstat(absLink);
    linkExists = true;
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }

  if (linkExists) {
    if (!replaceExisting) {
      throw new Error(`Refusing to overwrite existing destination without replaceExisting: ${absLink}`);
    }
    await removeLinkOrDir(absLink);
  }

  await fs.mkdir(path.dirname(absLink), { recursive: true });

  if (copy) {
    await fs.cp(absTarget, absLink, { recursive: true });
    return { mode: 'copy', linkPath: absLink, targetPath: absTarget };
  }

  try {
    if (platform === 'win32') {
      fsSync.symlinkSync(absTarget, absLink, 'junction');
      return { mode: 'junction', linkPath: absLink, targetPath: absTarget };
    }
    // Resolve both paths before computing the relative target. On macOS the
    // temporary directory lives under /var/..., a symlink to /private/var/...;
    // a relative target computed from the logical path resolves one level too
    // shallow and produces a dangling link.
    const realParent = await fs.realpath(linkParent).catch(() => path.resolve(linkParent));
    const realTarget = await fs.realpath(absTarget).catch(() => absTarget);
    const relTarget = path.relative(realParent, realTarget);
    fsSync.symlinkSync(relTarget === '' ? absTarget : relTarget, absLink, 'dir');
    return { mode: 'symlink', linkPath: absLink, targetPath: absTarget };
  } catch (err) {
    if (err && (err.code === 'EPERM' || err.code === 'ENOTSUP')) {
      await fs.cp(absTarget, absLink, { recursive: true });
      return { mode: 'copy-fallback', linkPath: absLink, targetPath: absTarget };
    }
    throw err;
  }
}
