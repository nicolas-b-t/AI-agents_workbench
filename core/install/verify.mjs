import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { exists, readJson, readTextLF, walkFiles } from '../lib/fs-utils.mjs';
import { TARGET_HARNESSES } from '../compiler/capabilities.mjs';
import { syncWorkspace } from '../compiler/index.mjs';
import { runAudit } from '../audit/index.mjs';
import { isForbiddenDestinationPath } from './manifest.mjs';

function sameSet(left, right) {
  if (!Array.isArray(left) || left.length !== right.length) return false;
  const values = new Set(left);
  return right.every((value) => values.has(value));
}

function summarizeFindings(findings, limit = 5) {
  return findings
    .slice(0, limit)
    .map((finding) => `${finding.ruleId} ${finding.file}: ${finding.message}`)
    .join('; ');
}

async function runTests(destination) {
  const testsDir = path.join(destination, 'tests');
  const testFiles = (await fs.readdir(testsDir))
    .filter((name) => name.endsWith('.test.mjs'))
    .sort()
    .map((name) => path.join('tests', name));
  if (testFiles.length === 0) {
    return { ok: false, status: null, detail: 'No tests/*.test.mjs files found' };
  }
  const result = spawnSync(process.execPath, ['--test', ...testFiles], {
    cwd: destination,
    encoding: 'utf8',
    timeout: 900000,
    env: {
      ...process.env,
      AWA_INSTALL_FULL_CHECK: '1',
      AWA_GLOBAL_CONFIG: path.join(destination, 'tmp', 'install-verify-no-global.json')
    }
  });
  const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.trim();
  return {
    ok: result.status === 0,
    status: result.status,
    detail: result.status === 0 ? '' : output.slice(-2000)
  };
}

export async function verifyInstall(plan, { mode = 'full' } = {}) {
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

  const workspacePath = path.join(plan.dest, 'workspace.json');
  add('workspace.json exists', await exists(workspacePath));
  if (await exists(workspacePath)) {
    try {
      const workspace = await readJson(workspacePath);
      add('workspace.json parses', true);
      add('workspace.json is workspace/5', workspace.schemaVersion === 'workspace/5');
      add(
        'workspace.json keeps the full six-harness baseline',
        sameSet(workspace?.harnesses?.enabled, TARGET_HARNESSES),
        JSON.stringify(workspace?.harnesses?.enabled ?? [])
      );
      const standardIds = (workspace?.baselineStandards?.alwaysEnabled ?? [])
        .map((entry) => (typeof entry === 'string' ? entry : entry?.id))
        .filter(Boolean);
      add(
        'workspace.json keeps PMBOK and ASD-STE100',
        standardIds.includes('STD-PMBOK') && standardIds.includes('STD-ASD-STE100')
      );
    } catch {
      add('workspace.json parses', false, 'invalid JSON');
    }
  }

  const packagePath = path.join(plan.dest, 'package.json');
  add('package.json exists', await exists(packagePath));
  if (await exists(packagePath)) {
    try {
      const pkg = await readJson(packagePath);
      add('package.json keeps the workspace name', pkg.name === 'agent-workspace-arch', String(pkg.name));
      add('package.json exposes the awa binary', pkg.bin?.awa === './core/cli.mjs');
    } catch {
      add('package.json parses', false, 'invalid JSON');
    }
  }

  const agentsPath = path.join(plan.dest, 'AGENTS.md');
  add('AGENTS.md exists', await exists(agentsPath));
  if (await exists(agentsPath)) {
    const agents = await readTextLF(agentsPath);
    add('AGENTS.md stays below 1500 bytes', Buffer.byteLength(agents, 'utf8') < 1500, String(Buffer.byteLength(agents, 'utf8')));
    add('AGENTS.md keeps PMBOK and ASD-STE100', /PMBOK/.test(agents) && /ASD-STE100/.test(agents));
  }
  const claudePath = path.join(plan.dest, 'CLAUDE.md');
  add('CLAUDE.md exists', await exists(claudePath));
  if (await exists(claudePath)) {
    add('CLAUDE.md references AGENTS.md', (await readTextLF(claudePath)).trim() === '@AGENTS.md');
  }

  for (const entry of [
    '.github/workflows/ci.yml',
    'core/cli.mjs',
    'core/install/index.mjs',
    'rules',
    'skills',
    'agents',
    'mcp',
    'demo-kb',
    'tests',
    'scripts',
    'docs/guides/installer.md'
  ]) {
    add(`${entry} exists`, await exists(path.join(plan.dest, entry)));
  }

  for (const entry of ['my-knowledge/README.md', 'my-knowledge/catalog.example.json', 'my-knowledge/files/.gitkeep']) {
    add(`${entry} exists`, await exists(path.join(plan.dest, entry)));
  }
  add('my-knowledge/catalog.json is not created', !(await exists(path.join(plan.dest, 'my-knowledge', 'catalog.json'))));
  const knowledgeFiles = path.join(plan.dest, 'my-knowledge', 'files');
  if (await exists(knowledgeFiles)) {
    const entries = (await fs.readdir(knowledgeFiles)).filter((name) => name !== '.gitkeep');
    add('my-knowledge/files is empty', entries.length === 0, entries.join(', '));
  }

  add('sources/README.md exists', await exists(path.join(plan.dest, 'sources', 'README.md')));
  add('sources/.gitkeep exists', await exists(path.join(plan.dest, 'sources', '.gitkeep')));
  if (await exists(path.join(plan.dest, 'sources'))) {
    const entries = (await fs.readdir(path.join(plan.dest, 'sources'))).filter(
      (name) => name !== 'README.md' && name !== '.gitkeep'
    );
    add('sources/ contains no pulled repositories', entries.length === 0, entries.join(', '));
  }

  add('overrides/README.md exists', await exists(path.join(plan.dest, 'overrides', 'README.md')));
  add(
    'referencias/indice-referencias.md exists',
    await exists(path.join(plan.dest, 'referencias', 'indice-referencias.md'))
  );

  if (plan.localConfigWritten) {
    const localPath = path.join(plan.dest, 'workspace.local.json');
    if (await exists(localPath)) {
      try {
        const local = await readJson(localPath);
        add('workspace.local.json parses', true);
        add(
          'workspace.local.json matches the harness selection',
          sameSet(local?.modules?.harnesses?.enabled, plan.harnesses)
        );
      } catch {
        add('workspace.local.json parses', false, 'invalid JSON');
      }
    } else {
      add('workspace.local.json exists', false);
    }
  } else if (!plan.merge) {
    add(
      'workspace.local.json is absent for a baseline selection',
      !(await exists(path.join(plan.dest, 'workspace.local.json')))
    );
  }

  if (!plan.merge) {
    for (const entry of [
      'tracking',
      'auditoria',
      'historico',
      'docs/guides/html',
      'docs/migracao-ai-workspace.md',
      'docs/resource-installer-plan.md',
      'report.html',
      '.git',
      'node_modules'
    ]) {
      add(`${entry} is not copied`, !(await exists(path.join(plan.dest, entry))));
    }
    add(
      'no private reference report is copied',
      !(await exists(path.join(plan.dest, 'referencias', 'relatorio-aderencia.md')))
    );

    const walked = await walkFiles(plan.dest, { includeSymlinks: true });
    const forbidden = walked
      .map((item) => item.relPath.replace(/\\/g, '/'))
      .filter((relPath) => isForbiddenDestinationPath(relPath));
    add('no private source paths are copied', forbidden.length === 0, forbidden.slice(0, 5).join(', '));
  }

  add('adapters/ exists after sync', await exists(path.join(plan.dest, 'adapters')));
  add('maps/ exists after sync', await exists(path.join(plan.dest, 'maps')));

  const syncCheck = await syncWorkspace(plan.dest, { check: true });
  add(
    'sync --check reports zero drift',
    syncCheck.ok,
    (syncCheck.diffs ?? []).slice(0, 5).map((diff) => `${diff.status}: ${diff.path}`).join('; ')
  );

  if (mode !== 'none') {
    const audit = await runAudit(plan.dest, mode === 'basic' ? { portabilityOnly: true } : { strict: true });
    add(
      mode === 'basic' ? 'audit --portability passes' : 'audit --strict passes',
      audit.ok,
      summarizeFindings(audit.findings ?? [])
    );
  }

  let tests = null;
  if (mode === 'full') {
    tests = await runTests(plan.dest);
    add('node --test tests/*.test.mjs passes', tests.ok, tests.detail);
  }

  return {
    ok: checks.every((check) => check.ok),
    mode,
    checks,
    syncCheck,
    tests
  };
}
