import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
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

test('ensureWithinRoot blocks a symlinked ancestor for a new file', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-containment-'));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-outside-'));
  try {
    await fs.symlink(outside, path.join(root, 'adapters'), process.platform === 'win32' ? 'junction' : 'dir');
    assert.throws(() => ensureWithinRoot(root, 'adapters/escape.txt'), /Symlink escape/i);
    assert.equal(await fs.stat(path.join(outside, 'escape.txt')).catch(() => null), null);
    assert.equal(ensureWithinRoot(root, 'safe/new-file.txt'), path.join(root, 'safe', 'new-file.txt'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test(
  'ensureWithinRoot rejects a broken symlink target',
  { skip: process.platform === 'win32' ? 'POSIX-only file symlink' : false },
  async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-broken-link-'));
    try {
      await fs.symlink(path.join(os.tmpdir(), `aiw-missing-${Date.now()}`), path.join(root, 'broken'), 'file');
      assert.throws(() => ensureWithinRoot(root, 'broken'), /broken symlink|Symlink escape/i);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }
);
