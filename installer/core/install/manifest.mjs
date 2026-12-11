import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { walkFiles } from '../lib/fs-utils.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';

export const PUBLIC_TOP_LEVEL = new Set([
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  'AGENTS.md',
  'CLAUDE.md',
  'CODE_OF_CONDUCT.md',
  'CONTRIBUTING.md',
  'LICENSE',
  'NOTICE',
  'README.md',
  'SECURITY.md',
  'agents',
  'core',
  'demo-kb',
  'docs',
  'install.mjs',
  'install.cmd',
  'install.command',
  'install.sh',
  'mcp',
  'my-knowledge',
  'overrides',
  'package.json',
  'projects',
  'references',
  'rules',
  'scripts',
  'skills',
  'sources',
  'tests',
  'workspace.global.example.json',
  'workspace.json'
]);

export const DISTRIBUTION_FILES = new Set([
  '.editorconfig', '.gitattributes', '.gitignore',
  'CODE_OF_CONDUCT.md', 'CONTRIBUTING.md', 'LICENSE', 'NOTICE', 'README.md', 'SECURITY.md',
  'install.mjs', 'install.cmd', 'install.command', 'install.sh'
]);

export function resolveInstallSource(directory) {
  const input = existsSync(directory) ? realpathSync(directory) : directory;
  const { installed, systemRoot, workspaceRoot } = resolveWorkspacePaths(input);
  if (installed) return { source: systemRoot, distributionRoot: workspaceRoot };

  const nested = path.join(systemRoot, 'installer');
  if (existsSync(path.join(nested, 'core', 'install', 'manifest.mjs'))) {
    return { source: nested, distributionRoot: systemRoot };
  }
  const parent = path.dirname(systemRoot);
  if (path.basename(systemRoot) === 'installer' && existsSync(path.join(parent, 'install.mjs'))) {
    return { source: systemRoot, distributionRoot: parent };
  }
  return { source: systemRoot, distributionRoot: systemRoot };
}

const TEXT_EXTENSIONS = new Set([
  '.css',
  '.csv',
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  '.html',
  '.js',
  '.json',
  '.md',
  '.mjs',
  '.sh',
  '.toml',
  '.txt',
  '.xml',
  '.yaml',
  '.yml'
]);

const TEXT_BASENAMES = new Set([
  '.editorconfig',
  '.gitattributes',
  '.gitignore',
  'LICENSE',
  'NOTICE'
]);

export function isTextPath(relPath) {
  const base = path.basename(relPath);
  const ext = path.extname(base).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || TEXT_BASENAMES.has(base);
}

/**
 * Decide whether a repository path belongs to the public template payload.
 * Private, runtime, generated, and module-specific data is excluded.
 */
export function classifyPublicPath(relPath) {
  const posixPath = String(relPath).replace(/\\/g, '/');
  const segments = posixPath.split('/').filter(Boolean);
  const top = segments[0];

  if (!top || !PUBLIC_TOP_LEVEL.has(top)) {
    return { include: false, reason: 'top-level path is not part of the public template' };
  }

  if (segments.some((name) =>
    /^(?:\.git|\.codex|\.agents|\.aiw|node_modules|tmp|runtime|\.DS_Store|Thumbs\.db|workspace\.(?:local|global)\.json)$/i.test(name) ||
    (name !== '.env.example' && /^\.env(?:\.|$)/i.test(name)) ||
    /\.(?:pem|key|log|bundle)$/i.test(name)
  )) {
    return { include: false, reason: 'private or local artifact' };
  }

  if (top === 'sources') {
    const allowed = posixPath === 'sources/README.md' || posixPath === 'sources/.gitkeep';
    return allowed
      ? { include: true, reason: '' }
      : { include: false, reason: 'sources/ contains manually pulled third-party repositories' };
  }

  if (top === 'my-knowledge') {
    const allowed = new Set([
      'my-knowledge/README.md',
      'my-knowledge/catalog.example.json',
      'my-knowledge/files/.gitkeep'
    ]);
    return allowed.has(posixPath)
      ? { include: true, reason: '' }
      : { include: false, reason: 'my-knowledge/ contains operator-private catalogs and files' };
  }

  if (top === 'projects') {
    const allowed =
      posixPath === 'projects/README.md'
      || posixPath === 'projects/_template'
      || posixPath.startsWith('projects/_template/');
    return allowed
      ? { include: true, reason: '' }
      : { include: false, reason: 'projects/ contains operator projects, not template files' };
  }

  if (top === 'references') {
    return posixPath === 'references/reference-index.md'
      ? { include: true, reason: '' }
      : { include: false, reason: 'references/ keeps only the metadata-only index template' };
  }

  if (top === 'docs') {
    if (posixPath.startsWith('docs/guides/html/')) {
      return { include: false, reason: 'docs/guides/html/ is internal-only' };
    }
    if (posixPath === 'docs/migration-ai-workspace.md' || posixPath === 'docs/resource-installer-plan.md') {
      return { include: false, reason: 'document is internal-only' };
    }
  }

  return { include: true, reason: '' };
}

/**
 * List every file that belongs in a fresh public workspace, plus a report of
 * skipped paths for logs and diagnostics.
 */
export async function listPayloadFiles(sourceRoot) {
  const { source, distributionRoot } = resolveInstallSource(sourceRoot);
  const files = [];
  const skipped = [];

  function include(item) {
    if (item.isSymlink) {
      skipped.push({ path: item.relPath, reason: 'symlink' });
      return;
    }
    const decision = classifyPublicPath(item.relPath);
    if (!decision.include) {
      skipped.push({ path: item.relPath, reason: decision.reason });
      return;
    }
    files.push({
      relPath: item.relPath.replace(/\\/g, '/'),
      absPath: item.absPath,
      text: isTextPath(item.relPath)
    });
  }

  const flags = { includeSymlinks: true };
  const distribution = source === path.join(distributionRoot, 'installer');
  for (const item of await walkFiles(source, flags)) {
    if (distribution && (item.relPath.startsWith('docs/') || (item.relPath !== '.gitignore' && DISTRIBUTION_FILES.has(item.relPath)))) continue;
    include(item);
  }
  if (distribution) {
    const rootFiles = await walkFiles(distributionRoot, {
      ...flags,
      ignoreDirs: new Set(['.git', 'installer'])
    });
    for (const item of rootFiles) {
      if (item.relPath.startsWith('docs/') || (item.relPath !== '.gitignore' && DISTRIBUTION_FILES.has(item.relPath))) include(item);
    }
  }

  files.sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'));
  skipped.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  return { files, skipped };
}

/**
 * Paths that must not appear in a fresh install. Generated adapters, maps,
 * runtime mounts, and the installer's own log are deliberately not listed.
 */
export const FORBIDDEN_DESTINATION_PATHS = Object.freeze([
  '.github',
  'tracking',
  'audit',
  'history',
  'docs/guides/html',
  'docs/migration-ai-workspace.md',
  'docs/resource-installer-plan.md',
  'report.html',
  'my-knowledge/catalog.json'
]);

export function isForbiddenDestinationPath(relPath) {
  const posixPath = String(relPath).replace(/\\/g, '/');
  if (FORBIDDEN_DESTINATION_PATHS.some((entry) => posixPath === entry || posixPath.startsWith(`${entry}/`))) {
    return true;
  }
  if (posixPath.startsWith('references/adherence-report')) return true;
  if (posixPath === 'my-knowledge/files' || posixPath.startsWith('my-knowledge/files/')) {
    return posixPath !== 'my-knowledge/files/.gitkeep';
  }
  return false;
}
