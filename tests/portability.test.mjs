import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runPortabilityAudit } from '../core/audit/portability.mjs';
import { ensureWithinRoot } from '../core/lib/fs-utils.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('portability audit passes with zero findings on repository', async () => {
  const res = await runPortabilityAudit(ROOT);
  assert.equal(res.findings.length, 0, JSON.stringify(res.findings));
  assert.ok(res.checkedFiles > 40);
});

test('ensureWithinRoot blocks parent directory traversal', () => {
  assert.throws(() => ensureWithinRoot(ROOT, '../../outside-file.txt'), /escape blocked/i);
});
