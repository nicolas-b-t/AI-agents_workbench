import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TARGET_HARNESSES } from '../core/harnesses/registry.mjs';
import { syncWorkspace } from '../core/compiler/index.mjs';
import { installWorkspace } from '../core/install/index.mjs';
import { listPayloadFiles, resolveInstallSource } from '../core/install/manifest.mjs';
import { exists, readJson, readTextLF } from '../core/lib/fs-utils.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'core', 'cli.mjs');
const { distributionRoot: DISTRIBUTION_ROOT } = resolveInstallSource(ROOT);
const LAUNCHER = path.join(path.basename(ROOT) === '.aiw' ? ROOT : DISTRIBUTION_ROOT, 'install.mjs');

async function tempDir(prefix = 'aiw-install-') {
  const base = await fs.realpath(os.tmpdir());
  return fs.mkdtemp(path.join(base, prefix));
}

async function cleanup(...directories) {
  for (const directory of directories) {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

async function install(options) {
  return installWorkspace(ROOT, { verify: 'none', ...options });
}

test('payload includes the public template and excludes private/runtime data', async () => {
  const { files } = await listPayloadFiles(ROOT);
  const paths = new Set(files.map((file) => file.relPath));

  for (const expected of [
    'AGENTS.md',
    'CLAUDE.md',
    'package.json',
    'workspace.json',
    'core/cli.mjs',
    'core/install/index.mjs',
    'rules/org-policy/org-rules.json',
    'skills/project-initiation/SKILL.md',
    'agents/workspace-auditor/AGENT.md',
    'mcp/repertory/mcp.json',
    'demo-kb/catalog.json',
    'my-knowledge/README.md',
    'my-knowledge/catalog.example.json',
    'my-knowledge/files/.gitkeep',
    'sources/README.md',
    'sources/.gitkeep',
    'overrides/README.md',
    'references/reference-index.md',
    'projects/README.md',
    'projects/_template/AGENTS.md',
    'projects/_template/docs/initiation/initiation-plan.md',
    'install.mjs',
    'tests/portability.test.mjs',
    'scripts/check-public-tree.mjs',
    'docs/guides/installer.md'
  ]) {
    assert.ok(paths.has(expected), `Missing payload file: ${expected}`);
  }

  for (const excluded of [
    '.github/workflows/ci.yml',
    'workspace.local.json',
    'adapters/opencode/opencode.json',
    'adapters/generated-manifest.json',
    'maps/workspace.xml',
    'my-knowledge/catalog.json',
    'my-knowledge/files/private.md',
    '.git/HEAD',
    'node_modules/example/index.js',
    'tmp/install.log',
    'docs/resource-installer-plan.md',
    'projects/sample-app/AGENTS.md',
    'report.html'
  ]) {
    assert.equal(paths.has(excluded), false, `Unexpected payload file: ${excluded}`);
  }

  assert.equal(files.every((file) => !file.relPath.startsWith('sources/') || file.relPath === 'sources/README.md' || file.relPath === 'sources/.gitkeep'), true);
  assert.equal(files.every((file) => !file.relPath.startsWith('my-knowledge/') || ['my-knowledge/README.md', 'my-knowledge/catalog.example.json', 'my-knowledge/files/.gitkeep'].includes(file.relPath)), true);
});

test('root install.mjs forwards flags to the installer CLI', () => {
  const out = execFileSync(process.execPath, [LAUNCHER, '--version'], {
    cwd: os.tmpdir(),
    encoding: 'utf8'
  });
  assert.match(out.trim(), /^\d+\.\d+\.\d+$/);
});

test('launcher rejects the distribution, its ancestor, and a destination under a sibling of installer', async () => {
  const temp = await tempDir();
  try {
    const alias = path.join(temp, 'alias');
    await fs.symlink(DISTRIBUTION_ROOT, alias, 'junction');
    for (const dest of [
      DISTRIBUTION_ROOT,
      path.dirname(DISTRIBUTION_ROOT),
      path.join(DISTRIBUTION_ROOT, 'docs', 'new-workspace'),
      path.join(alias, '..nested')
    ]) {
      const result = spawnSync(process.execPath, [LAUNCHER, '--dest', dest, '--harnesses', 'codex', '--dry-run'], {
        cwd: temp, encoding: 'utf8'
      });
      assert.equal(result.status, 1, result.stdout);
      assert.match(result.stderr, /source folder/);
    }
  } finally {
    await cleanup(temp);
  }
});

test('explicit global link rejects an existing command without executing it or creating the destination', async () => {
  const temp = await tempDir();
  try {
    const aiw = path.join(temp, process.platform === 'win32' ? 'aiw.cmd' : 'aiw');
    await fs.writeFile(aiw, 'existing aiw entry\n', { mode: 0o755 });
    const dest = path.join(temp, 'workspace');
    const result = spawnSync(process.execPath, [LAUNCHER, '--dest', dest, '--yes', '--link-cli'], {
      cwd: temp,
      env: { ...process.env, PATH: temp + path.delimiter + process.env.PATH },
      encoding: 'utf8'
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /already exists on PATH.*Continue without --link-cli/);
    assert.equal(await exists(dest), false);
    assert.equal(await fs.readFile(aiw, 'utf8'), 'existing aiw entry\n');
  } finally {
    await cleanup(temp);
  }
});

test('harness subset writes workspace.local.json and keeps the full tracked baseline', async () => {
  const dest = await tempDir();
  try {
    const result = await install({
      dest,
      yes: true,
      harnesses: ['codex'],
      json: true
    });
    assert.equal(result.ok, true, JSON.stringify(result.verification?.checks ?? []));
    assert.equal(result.applied, true);
    assert.deepEqual(result.harnesses, ['codex']);
    assert.equal(result.localConfig.written, true);
    assert.equal(result.linkCli, null);

    const workspace = await readJson(path.join(dest, '.aiw', 'workspace.json'));
    assert.equal(workspace.harnesses.enabled.length, TARGET_HARNESSES.length);
    assert.deepEqual([...workspace.harnesses.enabled].sort(), [...TARGET_HARNESSES].sort());

    const local = await readJson(path.join(dest, '.aiw', 'workspace.local.json'));
    assert.deepEqual(local.modules.harnesses.enabled, ['codex']);
    if (process.platform !== 'win32') {
      const mode = (await fs.stat(path.join(dest, '.aiw', 'workspace.local.json'))).mode & 0o777;
      assert.equal(mode, 0o600);
    }

    assert.ok(await exists(path.join(dest, '.aiw', 'adapters', 'codex', '.codex', 'config.toml')));
    assert.ok(await exists(path.join(dest, '.aiw', 'adapters', 'opencode', 'opencode.json')));
    assert.ok(await exists(path.join(dest, '.agents', 'skills')));
    assert.ok(await exists(path.join(dest, '.aiw', 'runtime', 'runtime-config.json')));
    assert.deepEqual((await fs.readdir(dest)).sort(), [
      '.agents', '.aiw', '.gitignore', 'AGENTS.md', 'CLAUDE.md', 'README.md', 'mcp', 'projects', 'resources', 'skills'
    ]);

    const check = await syncWorkspace(dest, { check: true });
    assert.equal(check.ok, true, JSON.stringify(check.diffs));
  } finally {
    await cleanup(dest);
  }
});

test('full baseline selection writes no local override', async () => {
  const dest = await tempDir();
  try {
    const result = await install({
      dest,
      yes: true,
      harnesses: [...TARGET_HARNESSES],
      json: true
    });
    assert.equal(result.ok, true);
    assert.equal(result.applied, true);
    assert.equal(result.localConfig.written, false);
    assert.equal(await exists(path.join(dest, '.aiw', 'workspace.local.json')), false);
    assert.equal(await exists(path.join(dest, '.aiw', 'runtime', 'runtime-config.json')), false);

    const workspace = await readJson(path.join(dest, '.aiw', 'workspace.json'));
    assert.equal(workspace.harnesses.enabled.length, TARGET_HARNESSES.length);
  } finally {
    await cleanup(dest);
  }
});

test('nonempty destinations and the retired merge flag leave existing files intact', async () => {
  const dest = await tempDir();
  try {
    await fs.writeFile(path.join(dest, 'keep.txt'), 'keep me\n', 'utf8');
    await assert.rejects(
      () => install({ dest, yes: true, harnesses: ['codex'], json: true }),
      /not empty/i
    );

    const result = spawnSync(process.execPath, [CLI, 'install', '--dest', dest, '--yes', '--merge'], { encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--merge has been retired.*empty installation folder/);
    assert.equal(await readTextLF(path.join(dest, 'keep.txt')), 'keep me\n');
    assert.deepEqual(await fs.readdir(dest), ['keep.txt']);
  } finally {
    await cleanup(dest);
  }
});

test('dry run does not create the destination', async () => {
  const parent = await tempDir();
  const dest = path.join(parent, 'workspace');
  try {
    const result = await installWorkspace(ROOT, {
      dest,
      json: true,
      dryRun: true,
      harnesses: ['codex'],
      verify: 'none'
    });
    assert.equal(result.ok, true);
    assert.equal(result.applied, false);
    assert.equal(result.plan.dest, path.resolve(dest));
    assert.equal(await exists(dest), false);
  } finally {
    await cleanup(parent);
  }
});

test('global config is created once and never overwritten', async () => {
  const destA = await tempDir();
  const destB = await tempDir();
  const fakeHome = await tempDir();
  const globalConfigPath = path.join(fakeHome, 'config.json');
  try {
    const first = await install({
      dest: destA,
      yes: true,
      harnesses: ['codex'],
      globalConfig: true,
      homeDir: fakeHome,
      globalConfigPath,
      json: true
    });
    assert.equal(first.ok, true);
    assert.equal(first.globalConfig.created, true);
    const original = await readTextLF(globalConfigPath);
    assert.match(original, /global-config\/1/);

    await fs.writeFile(globalConfigPath, `${original.trimEnd()}\n# user marker\n`, 'utf8');
    const second = await install({
      dest: destB,
      yes: true,
      harnesses: ['codex'],
      globalConfig: true,
      homeDir: fakeHome,
      globalConfigPath,
      json: true
    });
    assert.equal(second.ok, true);
    assert.equal(second.globalConfig.created, false);
    assert.equal(await readTextLF(globalConfigPath), `${original.trimEnd()}\n# user marker\n`);
  } finally {
    await cleanup(destA, destB, fakeHome);
  }
});

test('wire installs managed copies into an isolated home', async () => {
  const dest = await tempDir();
  const fakeHome = await tempDir();
  try {
    const result = await install({
      dest,
      yes: true,
      harnesses: ['codex'],
      wire: true,
      wireCopy: true,
      homeDir: fakeHome,
      json: true
    });
    assert.equal(result.ok, true, JSON.stringify(result.verification?.checks ?? []));
    assert.equal(result.wire.ok, true);
    const skill = path.join(fakeHome, '.agents', 'skills', 'project-initiation', 'SKILL.md');
    assert.ok(await exists(skill));
    assert.match(await readTextLF(skill), /name: project-initiation/);
    assert.ok(await exists(path.join(fakeHome, '.agents', 'skills', 'project-initiation', '.aiw-managed-wire.json')));
  } finally {
    await cleanup(dest, fakeHome);
  }
});

test('CLI exposes install and returns a JSON plan', async () => {
  const parent = await tempDir();
  const dest = path.join(parent, 'workspace');
  try {
    const help = spawnSync(process.execPath, [CLI, '--help'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(help.status, 0);
    const prefix = path.basename(ROOT) === '.aiw' ? '.aiw/' : ROOT === DISTRIBUTION_ROOT ? '' : 'installer/';
    assert.ok(help.stdout.includes(`node ${prefix}core/cli.mjs install`));

    const packageInfo = await readJson(path.join(ROOT, 'package.json'));
    const version = spawnSync(process.execPath, [CLI, '--version'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(version.status, 0);
    assert.equal(version.stdout.trim(), packageInfo.version);

    const result = spawnSync(
      process.execPath,
      [CLI, 'install', '--dest', dest, '--harnesses', 'codex', '--dry-run', '--json'],
      { cwd: ROOT, encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout);
    assert.equal(payload.ok, true);
    assert.equal(payload.applied, false);
    assert.equal(payload.plan.dest, path.resolve(dest));
  } finally {
    await cleanup(parent);
  }
});

test('CLI resolves the template when run from another directory', async () => {
  const cwd = await tempDir();
  const dest = path.join(cwd, 'workspace');
  try {
    const result = spawnSync(
      process.execPath,
      [CLI, 'install', '--dest', dest, '--harnesses', 'codex', '--dry-run', '--json'],
      { cwd, encoding: 'utf8' }
    );
    assert.equal(result.status, 0, result.stderr);
    const payload = JSON.parse(result.stdout);
    assert.equal(await fs.realpath(payload.source), await fs.realpath(ROOT));
    assert.equal(payload.plan.dest, path.resolve(dest));
    assert.equal(await exists(dest), false);
  } finally {
    await cleanup(cwd);
  }
});

test('linkCli can expose the installed workspace as aiw', async () => {
  const dest = await tempDir();
  let linked = null;
  try {
    const result = await installWorkspace(ROOT, {
      dest,
      yes: true,
      harnesses: ['codex'],
      json: true,
      verify: 'none',
      linkCli: true,
      checkCliLink: async () => ({ available: true }),
      linkCliRunner: async (plan) => {
        linked = plan.dest;
        return { ok: true, command: 'fake npm link', output: '' };
      }
    });
    assert.equal(result.ok, true);
    assert.equal(linked, path.resolve(dest));
    assert.equal(result.linkCli.ok, true);
    assert.equal(result.linkCli.command, 'fake npm link');
  } finally {
    await cleanup(dest);
  }
});

test('global link is rechecked immediately before the installer applies it', async () => {
  const dest = await tempDir();
  let copied = false;
  try {
    const result = await installWorkspace(ROOT, {
      dest,
      yes: true,
      harnesses: ['codex'],
      json: true,
      verify: 'none',
      linkCli: true,
      checkCliLink: async () => {
        copied = await exists(path.join(dest, '.aiw', 'core', 'cli.mjs'));
        return { available: !copied, reason: 'An aiw entry appeared during installation.' };
      },
      linkCliRunner: () => assert.fail('npm link must not run after the command becomes occupied')
    });
    assert.equal(copied, true);
    assert.equal(result.applied, true);
    assert.equal(result.linkCli.ok, false);
    assert.match(result.linkCli.output, /An aiw entry appeared/);
  } finally {
    await cleanup(dest);
  }
});

test(
  'full verification passes in a fresh install',
  { skip: process.env.AIW_INSTALL_FULL_CHECK === '1' ? 'nested full check' : false },
  async () => {
    const dest = await tempDir();
    try {
      const result = await installWorkspace(ROOT, {
        dest,
        yes: true,
        harnesses: ['codex'],
        json: true,
        verify: 'full'
      });
      assert.equal(result.ok, true, JSON.stringify(result.verification?.checks.filter((check) => !check.ok), null, 2));
      assert.equal(result.verification.ok, true);
      assert.ok(result.verification.checks.some((check) => check.name === 'sync --check reports zero drift'));
      assert.ok(result.verification.checks.some((check) => check.name === 'audit --strict passes'));
      const tests = result.verification.checks.find((check) => check.name === 'node --test tests/*.test.mjs passes');
      assert.ok(tests?.ok, tests?.detail);
    } finally {
      await cleanup(dest);
    }
  }
);
