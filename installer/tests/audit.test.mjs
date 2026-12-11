import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAudit } from '../core/audit/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('full strict audit passes with zero errors and zero warnings', async () => {
  const res = await runAudit(ROOT, { portabilityOnly: false, strict: true });
  assert.equal(res.ok, true, JSON.stringify(res.findings));
  assert.equal(res.errorCount, 0);
  assert.equal(res.warningCount, 0);
  assert.ok(res.metrics.context.rootAgentsBytes < 1500);
  assert.ok(res.metrics.context.totalAlwaysOnRules < 50);
  assert.equal(res.metrics.context.coreSkillCount, 5);
  assert.equal(res.metrics.context.coreAgentCount, 3);
});

test('full audit catches PORT-001, PORT-003, ORG-002, ORG-004, ORG-010, ORG-012, and DRIFT-001 violations', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-audit-neg-'));
  const skipTop = new Set(['.git', 'node_modules', 'tmp', '.agents', 'sources', 'projects', 'my-knowledge']);
  try {
    await fs.cp(ROOT, dir, {
      recursive: true,
      filter: (src) => {
        const rel = path.relative(ROOT, src).replace(/\\/g, '/');
        if (!rel) return true;
        if (skipTop.has(rel.split('/')[0])) return false;
        if (/^adapters\/[^/]+\/skills(?:\/|$)/.test(rel)) return false;
        return true;
      }
    });

    await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
    // PORT-001 + PORT-003 (CRLF)
    await fs.writeFile(path.join(dir, 'docs', 'bad-path.md'), 'Leak: C:\\Users\\alice\\secret\r\n');
    // ORG-004 (uppercase filename)
    await fs.writeFile(path.join(dir, 'docs', 'BadName.md'), '# Bad Name\n');
    // ORG-002 (directory depth > 4)
    const deepDir = path.join(dir, 'docs', 'a', 'b', 'c', 'd');
    await fs.mkdir(deepDir, { recursive: true });
    await fs.writeFile(path.join(deepDir, 'deep.md'), '# Too deep\n');
    // ORG-010 + ORG-012 in workspace.json
    const wsPath = path.join(dir, 'workspace.json');
    const ws = JSON.parse(await fs.readFile(wsPath, 'utf8'));
    ws.auditing.automaticRoutineAudits = true;
    ws.mcp.defaultEnabled = true;
    await fs.writeFile(wsPath, `${JSON.stringify(ws, null, 2)}\n`);
    // DRIFT-001
    await fs.writeFile(path.join(dir, 'maps', 'external-sources.xml'), '<stale/>\n');

    const res = await runAudit(dir, { portabilityOnly: false, strict: true });
    const rules = new Set(res.findings.map((f) => f.ruleId));
    assert.equal(res.ok, false);
    for (const expected of ['PORT-001', 'PORT-003', 'ORG-002', 'ORG-004', 'ORG-010', 'ORG-012', 'DRIFT-001']) {
      assert.equal(rules.has(expected), true, `Expected ${expected} in ${JSON.stringify([...rules])}`);
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
