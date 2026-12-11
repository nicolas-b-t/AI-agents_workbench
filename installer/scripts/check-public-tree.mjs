#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkFiles } from '../core/lib/fs-utils.mjs';
import { classifyPublicPath, DISTRIBUTION_FILES } from '../core/install/manifest.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ciFiles = new Set([
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
  '.github/ISSUE_TEMPLATE/feature_request.yml',
  '.github/pull_request_template.md',
  '.github/workflows/ci.yml'
]);

function allowed(file) {
  if (DISTRIBUTION_FILES.has(file) || ciFiles.has(file)) return true;
  if (file.startsWith('docs/')) return classifyPublicPath(file).include;
  if (!file.startsWith('installer/')) return false;
  const entry = file.slice('installer/'.length);
  if (['.gitignore', '.agents/.gitkeep', 'adapters/chatgpt/.agents/plugins/marketplace.json'].includes(entry)) return true;
  if (DISTRIBUTION_FILES.has(entry) || entry.startsWith('docs/')) return false;
  if (/^adapters\/codex\/\.codex\/(?:config\.toml|agents\/[a-z-]+\.toml)$/.test(entry)) return true;
  if (/^adapters\/dsh\/skills\/[a-z-]+\/SKILL\.md$/.test(entry)) return true;
  if (/^(adapters|maps)\//.test(entry)) {
    return !entry.split('/').includes('skills') && classifyPublicPath('core/' + entry).include;
  }
  return classifyPublicPath(entry).include;
}

function git(args) {
  return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
}

const archive = process.argv.includes('--archive');
let files;
if (archive) {
  files = (await walkFiles(root, { ignoreDirs: new Set(), includeSymlinks: true }))
    .map((item) => ({ name: item.relPath, symlink: item.isSymlink }));
} else {
  const gitRoot = await fs.realpath(git(['rev-parse', '--show-toplevel']).trim());
  if (path.relative(await fs.realpath(root), gitRoot)) throw new Error('Run the public tree guard from the distribution checkout.');
  files = git(['ls-files', '--stage', '-z']).split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    return { name: line.slice(tab + 1), symlink: !/^100(?:644|755) /.test(line) };
  });
}

const hits = files.filter((file) => file.symlink || !allowed(file.name));
if (hits.length) {
  console.error('Unexpected files in the public distribution:');
  for (const file of hits) console.error('  ' + file.name);
  process.exitCode = 1;
} else {
  console.log('Public tree guard: OK (' + files.length + ' files)');
}
