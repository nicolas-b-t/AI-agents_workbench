import fs from 'node:fs/promises';
import path from 'node:path';
import { exists, readJson, readTextLF, walkFiles } from '../lib/fs-utils.mjs';
import { resolveWorkspacePaths, OPERATOR_LAYOUT } from '../lib/workspace-paths.mjs';
import { TARGET_HARNESSES } from '../harnesses/registry.mjs';
import { syncWorkspace } from '../compiler/index.mjs';
import { runAudit } from '../audit/index.mjs';
import { isForbiddenDestinationPath } from './manifest.mjs';
import { sameSet } from './plan.mjs';
import { runCommandAsync } from './command.mjs';

function summarizeFindings(findings, limit = 5) {
  return findings
    .slice(0, limit)
    .map((finding) => `${finding.ruleId} ${finding.file}: ${finding.message}`)
    .join('; ');
}

async function runTests(destination, { signal } = {}) {
  const testsDir = path.join(destination, 'tests');
  const testFiles = (await fs.readdir(testsDir))
    .filter((name) => name.endsWith('.test.mjs'))
    .sort()
    .map((name) => path.join('tests', name));
  if (testFiles.length === 0) {
    return { ok: false, status: null, detail: 'No tests/*.test.mjs files found' };
  }
  const env = {
    ...process.env,
    AIW_INSTALL_FULL_CHECK: '1',
    AIW_GLOBAL_CONFIG: path.join(destination, 'tmp', 'install-verify-no-global.json')
  };
  delete env.NODE_TEST_CONTEXT;
  delete env.AIW_IGNORE_GLOBAL_CONFIG;
  const result = await runCommandAsync(process.execPath, ['--test', ...testFiles], {
    cwd: destination,
    timeoutMs: 900000,
    tailLimit: 128000,
    env,
    signal
  });
  const failedTests = result.stdout.match(/^not ok .*$(?:\n(?!  \.\.\.$).*)*/gm)
    ?.slice(0, 3).map((failure) => failure.slice(0, 1500)).join('\n');
  return {
    ok: result.ok,
    status: result.exitCode,
    detail: result.ok ? '' : (result.error || failedTests || result.tail.trim().slice(-2000))
  };
}

export async function verifyInstall(plan, { mode = 'full', localConfigWritten, testRunner, signal } = {}) {
  const { workspaceRoot, systemRoot, localConfig, installed } = resolveWorkspacePaths(plan.dest);
  const hasLocalConfig = localConfigWritten ?? Boolean(plan.localConfigWritten);
  const checks = [];
  const add = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
  add('installed workspace layout resolves', installed && systemRoot === plan.systemRoot);

  const workspacePath = path.join(systemRoot, 'workspace.json');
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

  const packagePath = path.join(systemRoot, 'package.json');
  add('package.json exists', await exists(packagePath));
  if (await exists(packagePath)) {
    try {
      const pkg = await readJson(packagePath);
      add('package.json keeps the workspace name', pkg.name === 'ai-agents_workbench', String(pkg.name));
      add('package.json exposes the aiw binary', pkg.bin?.aiw === './core/cli.mjs');
    } catch {
      add('package.json parses', false, 'invalid JSON');
    }
  }

  const agentsPath = path.join(workspaceRoot, 'AGENTS.md');
  add('AGENTS.md exists', await exists(agentsPath));
  if (await exists(agentsPath)) {
    const agents = await readTextLF(agentsPath);
    add('AGENTS.md stays below 1500 bytes', Buffer.byteLength(agents, 'utf8') < 1500, String(Buffer.byteLength(agents, 'utf8')));
    add('AGENTS.md keeps PMBOK and ASD-STE100', /PMBOK/.test(agents) && /ASD-STE100/.test(agents));
  }
  const claudePath = path.join(workspaceRoot, 'CLAUDE.md');
  add('CLAUDE.md exists', await exists(claudePath));
  if (await exists(claudePath)) {
    add('CLAUDE.md references AGENTS.md', (await readTextLF(claudePath)).trim() === '@AGENTS.md');
  }

  for (const entry of [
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
    add(`.aiw/${entry} exists`, await exists(path.join(systemRoot, entry)));
  }

  for (const { target } of OPERATOR_LAYOUT.seededFiles.filter((item) => item.checkAtRoot)) {
    add(`${target} exists`, await exists(path.join(workspaceRoot, target)));
  }
  for (const entry of OPERATOR_LAYOUT.emptyDirs) {
    const entries = await fs.readdir(path.join(workspaceRoot, entry)).catch(() => null);
    add(`${entry}/ starts empty`, entries?.length === 0, entries?.join(', '));
  }
  const topLevel = await fs.readdir(workspaceRoot);
  add('workbench root contains operator folders and entry points', sameSet(topLevel, OPERATOR_LAYOUT.expectedTopLevel), topLevel.join(', '));

  if (hasLocalConfig) {
    if (await exists(localConfig)) {
      try {
        const local = await readJson(localConfig);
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
  } else {
    add(
      'workspace.local.json is absent for a baseline selection',
      !(await exists(localConfig))
    );
  }

  add('distribution workflow is absent', !(await exists(path.join(systemRoot, '.github'))));
  const walked = await walkFiles(systemRoot, { includeSymlinks: true });
  const forbidden = walked.map((item) => item.relPath).filter(isForbiddenDestinationPath);
  add('no private source paths are copied', forbidden.length === 0, forbidden.slice(0, 5).join(', '));

  add('.aiw/adapters/ exists after sync', await exists(path.join(systemRoot, 'adapters')));
  add('.aiw/maps/ exists after sync', await exists(path.join(systemRoot, 'maps')));

  const syncCheck = await syncWorkspace(workspaceRoot, { check: true });
  add(
    'sync --check reports zero drift',
    syncCheck.ok,
    (syncCheck.diffs ?? []).slice(0, 5).map((diff) => `${diff.status}: ${diff.path}`).join('; ')
  );

  if (mode !== 'none') {
    const audit = await runAudit(workspaceRoot, mode === 'basic' ? { portabilityOnly: true } : { strict: true });
    add(
      mode === 'basic' ? 'audit --portability passes' : 'audit --strict passes',
      audit.ok,
      summarizeFindings(audit.findings ?? [])
    );
  }

  let tests = null;
  if (mode === 'full') {
    // Run the bundled tests as a source-tree suite inside the installed system.
    tests = await (testRunner ?? runTests)(systemRoot, { signal });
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
