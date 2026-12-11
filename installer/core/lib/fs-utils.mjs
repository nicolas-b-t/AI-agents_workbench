import crypto from 'node:crypto';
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

function deepestExistingPath(targetPath) {
  let current = path.resolve(targetPath);
  for (;;) {
    try {
      fsSync.lstatSync(current);
      return current;
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
    const parent = path.dirname(current);
    if (parent === current) return current;
    current = parent;
  }
}

function realpathOrBlock(candidate, candidatePath) {
  try {
    return fsSync.realpathSync(candidate);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      throw new Error(`Symlink escape blocked: "${candidatePath}" contains a broken symlink`);
    }
    throw err;
  }
}

function isOutside(parent, candidate) {
  const rel = path.relative(parent, candidate);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

export function ensureWithinRoot(rootDir, candidatePath) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.isAbsolute(candidatePath)
    ? path.resolve(candidatePath)
    : path.resolve(resolvedRoot, candidatePath);

  if (isOutside(resolvedRoot, resolvedTarget)) {
    throw new Error(`Path escape blocked: "${candidatePath}" escapes root "${resolvedRoot}"`);
  }

  // Resolve the deepest existing ancestor of both paths. A new target can sit
  // below a symlinked directory; checking only an existing final target would
  // miss that redirect and allow a write outside the root.
  const rootProbe = deepestExistingPath(resolvedRoot);
  const targetProbe = deepestExistingPath(resolvedTarget);
  const realRoot = realpathOrBlock(rootProbe, resolvedRoot);
  const realTarget = realpathOrBlock(targetProbe, resolvedTarget);
  if (isOutside(realRoot, realTarget)) {
    throw new Error(`Symlink escape blocked: "${candidatePath}" resolves outside root`);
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

export async function writeTextLF(filePath, content, { trailingNewline = true, ifChanged = false, mode } = {}) {
  let text = normalizeLF(content);
  if (trailingNewline && text.length > 0 && !text.endsWith('\n')) {
    text += '\n';
  }
  if (ifChanged) {
    try {
      if (!(await fs.lstat(filePath)).isFile()) {
        throw new Error(`Expected a regular output file: ${filePath}`);
      }
      if ((await fs.readFile(filePath)).equals(Buffer.from(text))) {
        if (typeof mode === 'number' && process.platform !== 'win32') {
          await fs.chmod(filePath, mode);
        }
        return false;
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err;
    }
  }
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`);
  try {
    const writeOpts = typeof mode === 'number' && process.platform !== 'win32'
      ? { encoding: 'utf8', mode }
      : { encoding: 'utf8' };
    await fs.writeFile(tmpPath, text, writeOpts);
    await fs.rename(tmpPath, filePath);
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => {});
    throw err;
  }
  return true;
}

export async function writeJsonLF(filePath, data, options) {
  return writeTextLF(filePath, `${JSON.stringify(data, null, 2)}\n`, options);
}

export async function writePrivateJsonLF(filePath, data, options) {
  return writeJsonLF(filePath, data, { ...options, mode: 0o600 });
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
