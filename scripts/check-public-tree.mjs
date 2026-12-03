#!/usr/bin/env node
// Fail when a path that belongs to the private lab is tracked in the public tree.
import { execSync } from 'node:child_process';

const blocked = [
  'tracking/',
  'auditoria/',
  'historico/',
  'docs/guides/html/',
  'docs/migracao-ai-workspace.md',
  'docs/resource-installer-plan.md',
  'referencias/relatorio-aderencia',
  'report.html'
];

const tracked = execSync('git ls-files', { encoding: 'utf8' })
  .split('\n')
  .map((line) => line.trim())
  .filter(Boolean);

const hits = tracked.filter((file) =>
  blocked.some((entry) => file === entry || file.startsWith(entry))
);

if (hits.length > 0) {
  console.error('Internal-only paths are tracked in the public tree:');
  for (const file of hits) {
    console.error(`  ${file}`);
  }
  process.exit(1);
}

console.log(`Public tree guard: OK (${tracked.length} tracked files)`);
