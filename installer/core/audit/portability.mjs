import fs from 'node:fs/promises';
import path from 'node:path';
import { readJson, walkFiles } from '../lib/fs-utils.mjs';
import { resolveInstallSource } from '../install/manifest.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { SYMLINK_HARNESSES } from '../harnesses/registry.mjs';
import { getModuleDefinition } from '../modules/registry.mjs';

const TEXT_EXTENSIONS = new Set([
  '.md', '.json', '.mjs', '.js', '.xml', '.yml', '.yaml', '.toml', '.sh', '.editorconfig', '.gitattributes', '.gitignore'
]);

const HARDCODED_OS_PATH_RE = /(?:[A-Za-z]:\\(?:Users|Program Files|Windows)\\|\/(?:Users|home)\/[A-Za-z0-9._-]+\/)/;
const SYMLINK_MOUNT_PREFIXES = [
  '.agents/skills',
  ...SYMLINK_HARNESSES.map((harness) => `adapters/${harness}/skills`)
];
const BUILTIN_MCP_SERVERS = Object.keys(getModuleDefinition('mcp')?.defaultServers || {});

function isTextCandidate(relPath) {
  const base = path.basename(relPath);
  const ext = path.extname(base).toLowerCase();
  return TEXT_EXTENSIONS.has(ext) || base.startsWith('.');
}

function isRuntimeOrMountPath(relPath, installed) {
  if (
    relPath === 'workspace.local.json'
    || relPath === '.agents/runtime-config.json'
    || relPath.startsWith('.agents/local-mcp/')
    || (installed && relPath.startsWith('adapters/dsh/skills/'))
  ) {
    return true;
  }
  return SYMLINK_MOUNT_PREFIXES.some((prefix) => relPath === prefix || relPath.startsWith(`${prefix}/`));
}

/**
 * Walk a workspace system directory once and filter out runtime/symlink-mount entries.
 */
export async function collectAuditableFiles(systemRoot, { installed = false } = {}) {
  const ignoreDirs = new Set(['.git', 'node_modules', 'projects', 'sources', 'my-knowledge', 'tmp']);
  if (installed) ignoreDirs.add('runtime');
  const raw = await walkFiles(systemRoot, { ignoreDirs, includeSymlinks: true });
  const { source, distributionRoot } = resolveInstallSource(systemRoot);
  if (source === path.join(distributionRoot, 'installer')) {
    const docs = await walkFiles(path.join(distributionRoot, 'docs'), { ignoreDirs, includeSymlinks: true });
    raw.push(...docs.map((item) => ({ ...item, relPath: 'docs/' + item.relPath })));
  }
  return raw.filter((item) => !isRuntimeOrMountPath(item.relPath, installed));
}

async function existsExactCase(rootDir, relPath) {
  const cleanRel = relPath.replace(/^\.\//, '');
  const segments = cleanRel.split('/').filter(Boolean);
  let current = rootDir;
  for (const seg of segments) {
    let entries;
    try {
      entries = await fs.readdir(current);
    } catch {
      return false;
    }
    if (!entries.includes(seg)) {
      return false;
    }
    current = path.join(current, seg);
  }
  return true;
}

export async function runPortabilityAudit(projectRoot, { walked: prewalked, installed: preInstalled } = {}) {
  const layout = resolveWorkspacePaths(projectRoot);
  const root = layout.systemRoot;
  const installed = preInstalled ?? layout.installed;
  const walked = prewalked ?? await collectAuditableFiles(root, { installed });
  const findings = [];

  for (const item of walked) {
    const rel = item.relPath;
    if (isRuntimeOrMountPath(rel, installed)) continue;

    // PORT-002: zero tracked symlinks outside gitignored mount points
    if (item.isSymlink) {
      findings.push({
        ruleId: 'PORT-002',
        severity: 'error',
        file: rel,
        message: 'Unexpected symlink inside tracked directory'
      });
      continue;
    }

    if (!isTextCandidate(rel)) continue;

    const rawBytes = await fs.readFile(item.absPath);
    // Check UTF-8 BOM
    if (rawBytes.length >= 3 && rawBytes[0] === 0xEF && rawBytes[1] === 0xBB && rawBytes[2] === 0xBF) {
      findings.push({
        ruleId: 'PORT-003',
        severity: 'error',
        file: rel,
        message: 'UTF-8 BOM detected (strict LF without BOM required)'
      });
    }

    const text = rawBytes.toString('utf8');
    // PORT-003: strict LF
    if (text.includes('\r')) {
      findings.push({
        ruleId: 'PORT-003',
        severity: 'error',
        file: rel,
        message: 'CRLF or CR line ending detected (strict LF required)'
      });
    }

    // PORT-003: executable shebang check for CLI and MCP servers
    if ((rel === 'core/cli.mjs' || /^mcp\/[^/]+\/server\.mjs$/.test(rel)) && !text.startsWith('#!/usr/bin/env node\n')) {
      findings.push({
        ruleId: 'PORT-003',
        severity: 'error',
        file: rel,
        message: 'Missing #!/usr/bin/env node LF shebang'
      });
    }

    // PORT-001: zero hardcoded OS paths
    if (!rel.startsWith('tests/') && HARDCODED_OS_PATH_RE.test(text)) {
      findings.push({
        ruleId: 'PORT-001',
        severity: 'error',
        file: rel,
        message: 'Hardcoded OS-specific user/system path found'
      });
    }
  }

  // PORT-004: exact-case paths in demo-kb catalog and MCP server args
  const demoCatalogPath = path.join(root, 'demo-kb', 'catalog.json');
  try {
    const demoCatalog = await readJson(demoCatalogPath);
    for (const entry of demoCatalog.entries || []) {
      const rel = `demo-kb/${entry.path.replace(/^\.\//, '')}`;
      if (!(await existsExactCase(root, rel))) {
        findings.push({
          ruleId: 'PORT-004',
          severity: 'error',
          file: 'demo-kb/catalog.json',
          message: `Case-sensitive path missing on disk: ${rel}`
        });
      }
    }
  } catch (err) {
    findings.push({
      ruleId: 'PORT-004',
      severity: 'error',
      file: 'demo-kb/catalog.json',
      message: `Unable to read demo catalog: ${err.message}`
    });
  }

  for (const srv of BUILTIN_MCP_SERVERS) {
    const relScript = `mcp/${srv}/server.mjs`;
    if (!(await existsExactCase(root, relScript))) {
      findings.push({
        ruleId: 'PORT-004',
        severity: 'error',
        file: `mcp/${srv}/mcp.json`,
        message: `Exact-case MCP server script missing: ${relScript}`
      });
    }
  }

  return {
    checkedFiles: walked.length,
    findings
  };
}
