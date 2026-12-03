import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { listCategories, listKbEntries, readKbExcerpt, searchKb } from '../core/kb/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('demo-kb contains 10 public standards and supports bounded excerpt reads', async () => {
  const entries = await listKbEntries(ROOT, { source: 'demo-kb' });
  assert.equal(entries.length, 10);

  const cats = await listCategories(ROOT);
  assert.ok(cats.some((c) => c.category === 'security-standards' && c.count >= 2));

  const hits = await searchKb(ROOT, { query: 'code review', limit: 3 });
  assert.equal(hits[0].id, 'DEMO-009');

  const excerpt = await readKbExcerpt(ROOT, 'DEMO-005', { maxBytes: 512, offset: 0 });
  assert.equal(excerpt.returnedBytes, 512);
  assert.equal(excerpt.truncated, true);
  assert.ok(excerpt.totalBytes > 30720);
});

test('BYODB supports user extra catalog in temporary workspace without copying files', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'awa-byodb-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'my-knowledge', 'files'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'my-knowledge', 'files', 'custom.md'), '# Custom Rule\nZero copy lookup test.\n');
    await fs.writeFile(path.join(tmpDir, 'my-knowledge', 'catalog.json'), JSON.stringify({
      schemaVersion: 'kb-catalog/1',
      name: 'user-private',
      entries: [
        {
          id: 'PRIV-001',
          title: 'Private Test Standard',
          category: 'custom',
          tags: ['private', 'lookup'],
          summary: 'Custom private standard',
          path: './files/custom.md'
        }
      ]
    }, null, 2));

    const results = await searchKb(tmpDir, { query: 'Private', limit: 5 });
    assert.equal(results.length, 1);
    assert.equal(results[0].id, 'PRIV-001');

    const excerpt = await readKbExcerpt(tmpDir, 'PRIV-001', { maxBytes: 256 });
    assert.match(excerpt.excerpt, /Zero copy lookup test/);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('scoped lookup skips unrelated catalogs and read stops at the first matching ID', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'awa-catalog-order-'));
  try {
    const fixture = {
      'workspace.json': { kb: { extraCatalogs: ['./demo-kb/catalog.json', './extra/catalog.json'] } },
      'demo-kb/catalog.json': { entries: [{ id: 'DUP-001', title: 'First', path: 'first.md' }] },
      'extra/catalog.json': { name: 'demo-kb', entries: [{ id: 'DUP-001', title: 'Second', path: 'second.md' }] }
    };
    for (const [file, data] of Object.entries(fixture)) {
      const destination = path.join(root, file);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      await fs.writeFile(destination, JSON.stringify(data));
    }
    await fs.writeFile(path.join(root, 'demo-kb', 'first.md'), 'Original public reference.\n');
    await fs.mkdir(path.join(root, 'my-knowledge'));
    await fs.writeFile(path.join(root, 'my-knowledge', 'catalog.json'), 'Invalid JSON in an unrelated catalog');

    const results = await searchKb(root, { query: '', source: 'demo-kb', ignoreGlobal: true });
    assert.deepEqual(results.map((entry) => entry.title), ['First', 'Second']);
    const excerpt = await readKbExcerpt(root, 'DUP-001', { ignoreGlobal: true });
    assert.equal(excerpt.title, 'First');
    assert.equal(excerpt.excerpt, 'Original public reference.\n');
  } finally {
    assert.equal(path.dirname(root), os.tmpdir());
    await fs.rm(root, { recursive: true, force: true });
  }
});
