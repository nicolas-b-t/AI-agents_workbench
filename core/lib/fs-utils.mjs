import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';

export const DEFAULT_IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'tmp',
  '.tmp',
  '.DS_Store'
]);

export function toPosix(p) {
  return String(p).replace(/\\/g, '/');
}

export function normalizeLF(text) {
  let out = String(text ?? '');
  if (out.charCodeAt(0) === 0xFEFF) out = out.slice(1);
  return out.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

export async function exists(targetPath) {
  try {
    await fs.lstat(targetPath);
    return true;
  } catch {
    return false;
  }
}

export function ensureWithinRoot(rootDir, candidatePath) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.isAbsolute(candidatePath)
    ? path.resolve(candidatePath)
    : path.resolve(resolvedRoot, candidatePath);

  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error(`Path escape blocked: "${candidatePath}" escapes root "${resolvedRoot}"`);
  }

  if (fsSync.existsSync(resolvedRoot) && fsSync.existsSync(resolvedTarget)) {
    const realRoot = fsSync.realpathSync(resolvedRoot);
    const realTarget = fsSync.realpathSync(resolvedTarget);
    const realRel = path.relative(realRoot, realTarget);
    if (realRel === '..' || realRel.startsWith(`..${path.sep}`) || path.isAbsolute(realRel)) {
      throw new Error(`Symlink escape blocked: "${candidatePath}" resolves outside root`);
    }
  }

  return resolvedTarget;
}

export async function readTextLF(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  return normalizeLF(raw);
}

export async function readJson(filePath) {
  const raw = await readTextLF(filePath);
  return JSON.parse(raw);
}

export async function writeTextLF(filePath, content, { trailingNewline = true, ifChanged = false } = {}) {
  let text = normalizeLF(content);
  if (trailingNewline && text.length > 0 && !text.endsWith('\n')) {
    text += '\n';
  }
  if (ifChanged) {
    try {
      if (!(await fs.lstat(filePath)).isFile()) {
        throw new Error(`Expected a regular output file: ${filePath}`);
      }
      if ((await fs.readFile(filePath)).equals(Buffer.from(text))) return false;
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, text, 'utf8');
  return true;
}

export async function writeJsonLF(filePath, data, options) {
  return writeTextLF(filePath, `${JSON.stringify(data, null, 2)}\n`, options);
}

export async function walkFiles(rootDir, {
  ignoreDirs = DEFAULT_IGNORE_DIRS,
  includeSymlinks = false
} = {}) {
  const absRoot = path.resolve(rootDir);
  const results = [];

  async function visit(currentAbs, relPrefix, depth) {
    let entries;
    try {
      entries = await fs.readdir(currentAbs, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
      const absPath = path.join(currentAbs, entry.name);
      if (entry.isSymbolicLink()) {
        if (includeSymlinks) {
          results.push({ relPath, absPath, isSymlink: true, isDirectory: false, depth });
        }
        continue;
      }
      if (entry.isDirectory()) {
        if (ignoreDirs.has(entry.name)) continue;
        await visit(absPath, relPath, depth + 1);
      } else if (entry.isFile()) {
        results.push({ relPath, absPath, isSymlink: false, isDirectory: false, depth });
      }
    }
  }

  if (await exists(absRoot)) {
    await visit(absRoot, '', 0);
  }
  return results;
}
