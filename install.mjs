#!/usr/bin/env node
// Root entry point for the workspace installer.
// Usage: node install.mjs --dest <folder> [--harnesses h1,h2] [--yes]
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const cliPath = path.join(root, 'core', 'cli.mjs');

const forwarded = process.argv.slice(2);
const needsCommand = forwarded.length === 0 || forwarded[0].startsWith('-');
const argv = needsCommand ? ['install', ...forwarded] : forwarded;

const result = spawnSync(process.execPath, [cliPath, ...argv], {
  cwd: process.cwd(),
  stdio: 'inherit'
});

if (result.error) {
  console.error(`Installer failed: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
