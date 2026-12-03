import test from 'node:test';
import assert from 'node:assert/strict';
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
