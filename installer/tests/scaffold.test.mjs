import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scaffoldProject } from '../core/scaffold/project.mjs';
import { readJson, readTextLF } from '../core/lib/fs-utils.mjs';

const cli = fileURLToPath(new URL('../core/cli.mjs', import.meta.url));

test('scaffoldProject creates baseline PMBOK/ASD-STE100 structure and rejects bad slugs', async () => {
  const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-scaffold-'));
  try {
    const res = await scaffoldProject(tmpRoot, {
      slug: 'sample-api-service',
      title: 'Sample API Service',
      profile: 'standard',
      targetDir: 'projects'
    });
    assert.equal(res.created, true);

    const agentsMd = await readTextLF(path.join(tmpRoot, 'projects', 'sample-api-service', 'AGENTS.md'));
    assert.match(agentsMd, /PMBOK/);
    assert.match(agentsMd, /ASD-STE100/);
    const initiation = await readTextLF(path.join(tmpRoot, res.path, 'docs/initiation/initiation-plan.md'));
    assert.match(initiation, /Interview Checklist/);

    const ws = await readJson(path.join(tmpRoot, 'projects', 'sample-api-service', 'workspace.json'));
    assert.equal(ws.auditing.automaticRoutineAudits, false);
    assert.equal(ws.auditing.perRepertoryRules, false);

    await assert.rejects(
      () => scaffoldProject(tmpRoot, { slug: 'Bad Slug', title: 'X' }),
      /Invalid project slug/
    );
  } finally {
    await fs.rm(tmpRoot, { recursive: true, force: true });
  }
});

test('scaffold CLI records the brief and rejects paths outside the workspace', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-brief-'));
  try {
    const workspace = path.join(temp, 'workspace');
    const external = path.join(temp, 'external');
    await fs.mkdir(workspace);
    await fs.mkdir(external);
    await fs.writeFile(path.join(workspace, 'brief.md'), 'Goal: build a catalog.\n');
    await fs.writeFile(path.join(external, 'brief.md'), 'Outside the workspace.\n');
    await fs.symlink(external, path.join(workspace, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');

    await assert.rejects(
      () => scaffoldProject(workspace, { slug: 'blocked', title: 'Blocked', briefPath: 'linked/brief.md' }),
      /Symlink escape blocked/
    );
    await assert.rejects(() => fs.stat(path.join(workspace, 'projects')), { code: 'ENOENT' });

    const result = JSON.parse(execFileSync(process.execPath, [
      cli, 'scaffold', '--project', workspace, '--slug', 'sample', '--title', 'Sample', '--brief', 'brief.md'
    ], { encoding: 'utf8' }));
    const plan = await readTextLF(path.join(workspace, result.path, 'docs/initiation/initiation-plan.md'));
    assert.match(plan, /## Confirmed Interview\n\nGoal: build a catalog\./);
    assert.doesNotMatch(plan, /Interview Checklist/);
  } finally {
    assert.equal(path.dirname(temp), os.tmpdir());
    await fs.rm(temp, { recursive: true, force: true });
  }
});
