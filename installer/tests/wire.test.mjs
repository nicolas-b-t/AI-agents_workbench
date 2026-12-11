import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { applyGlobalWire, MANAGED_MARKER_FILE, unwireGlobalWire } from '../core/wire/index.mjs';
import { createDirLink, inspectManagedTarget } from '../core/lib/link-utils.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'core', 'cli.mjs');

function runCli(args) {
  return spawnSync('node', [CLI, ...args], { encoding: 'utf8' });
}

test('wire previews dry-run, applies, and unwires symlink/junction cleanly inside isolated HOME', async () => {
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-home-'));
  try {
    const dry = await applyGlobalWire(ROOT, {
      homeDir: fakeHome,
      harnesses: ['antigravity', 'codex'],
      dryRun: true
    });
    assert.equal(dry.ok, true);
    assert.equal(dry.dryRun, true);
    assert.ok(dry.actions.some((item) => item.harness === 'antigravity'));
    assert.ok(dry.actions.some((item) => item.harness === 'codex'));
    assert.ok(dry.actions.every((item) => !item.applied));

    const applied = await applyGlobalWire(ROOT, {
      homeDir: fakeHome,
      harnesses: ['codex'],
      dryRun: false
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.actions[0].applied, true);
    const destPath = path.join(fakeHome, '.agents', 'skills', 'project-initiation');
    const stat = await fs.lstat(destPath);
    assert.ok(stat.isSymbolicLink() || stat.isDirectory());
    assert.match(await fs.readFile(path.join(destPath, 'SKILL.md'), 'utf8'), /name: project-initiation/);

    const removed = await unwireGlobalWire(ROOT, {
      homeDir: fakeHome,
      harnesses: ['codex']
    });
    assert.equal(removed.ok, true);
    assert.equal(removed.actions[0].removed, true);
    await assert.rejects(() => fs.lstat(destPath), { code: 'ENOENT' });
    const parentStat = await fs.lstat(path.join(fakeHome, '.agents', 'skills'));
    assert.equal(parentStat.isDirectory(), true);
  } finally {
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('wire --apply refuses to overwrite pre-existing unmanaged directory and preserves user files', async () => {
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-conflict-'));
  try {
    const destDir = path.join(fakeHome, '.agents', 'skills', 'project-initiation');
    await fs.mkdir(destDir, { recursive: true });
    const userFile = path.join(destDir, 'user-note.md');
    await fs.writeFile(userFile, '# Keep me safe\nImportant user data.\n', 'utf8');

    const res = runCli(['wire', '--apply', '--harnesses', 'codex', '--home', fakeHome]);
    assert.equal(res.status, 1, `Expected exit 1 on conflict, got ${res.status}: ${res.stdout}`);
    const payload = JSON.parse(res.stdout);
    assert.equal(payload.ok, false);
    const action = payload.actions.find((item) => item.destination === destDir);
    assert.equal(action.conflict, true);
    assert.equal(action.applied, false);

    const preserved = await fs.readFile(userFile, 'utf8');
    assert.equal(preserved, '# Keep me safe\nImportant user data.\n');
  } finally {
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('CLI wire --unwire actually uninstalls managed link and --unwire --dry-run only previews', async () => {
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-unwire-cli-'));
  try {
    const applyRes = runCli(['wire', '--apply', '--harnesses', 'codex', '--home', fakeHome]);
    assert.equal(applyRes.status, 0, applyRes.stderr);

    const destPath = path.join(fakeHome, '.agents', 'skills', 'project-initiation');
    assert.ok(await fs.lstat(destPath));

    const dryUnwire = runCli(['wire', '--unwire', '--dry-run', '--harnesses', 'codex', '--home', fakeHome]);
    assert.equal(dryUnwire.status, 0);
    const dryPayload = JSON.parse(dryUnwire.stdout);
    assert.equal(dryPayload.dryRun, true);
    assert.equal(dryPayload.actions[0].status, 'dry-run-remove');
    assert.ok(await fs.lstat(destPath));

    const unwireRes = runCli(['wire', '--unwire', '--harnesses', 'codex', '--home', fakeHome]);
    assert.equal(unwireRes.status, 0, unwireRes.stderr);
    const unwirePayload = JSON.parse(unwireRes.stdout);
    assert.equal(unwirePayload.ok, true);
    assert.equal(unwirePayload.dryRun, false);
    assert.equal(unwirePayload.actions[0].removed, true);
    assert.equal(unwirePayload.actions[0].status, 'removed');

    await assert.rejects(() => fs.lstat(destPath), { code: 'ENOENT' });
  } finally {
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('wire --copy marks ownership, allows idempotent re-apply, unwires cleanly, and protects unmanaged dirs on --unwire', async () => {
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-copy-'));
  try {
    const first = runCli(['wire', '--apply', '--copy', '--harnesses', 'antigravity', '--home', fakeHome]);
    assert.equal(first.status, 0, first.stderr);
    const destDir = path.join(fakeHome, '.gemini', 'antigravity', 'skills-ai-agents_workbench');
    const marker = JSON.parse(await fs.readFile(path.join(destDir, MANAGED_MARKER_FILE), 'utf8'));
    assert.equal(marker.managedBy, 'ai-agents_workbench');

    // Re-applying over managed copy succeeds cleanly
    const second = runCli(['wire', '--apply', '--copy', '--harnesses', 'antigravity', '--home', fakeHome]);
    assert.equal(second.status, 0, second.stderr);

    // Unwiring removes managed copy
    const unwireManaged = runCli(['wire', '--unwire', '--harnesses', 'antigravity', '--home', fakeHome]);
    assert.equal(unwireManaged.status, 0, unwireManaged.stderr);
    await assert.rejects(() => fs.lstat(destDir), { code: 'ENOENT' });

    // Unmanaged directory with keep.txt is NOT removed by --unwire
    await fs.mkdir(destDir, { recursive: true });
    await fs.writeFile(path.join(destDir, 'keep.txt'), 'do not delete', 'utf8');
    const unwireUnmanaged = runCli(['wire', '--unwire', '--harnesses', 'antigravity', '--home', fakeHome]);
    assert.equal(unwireUnmanaged.status, 1);
    const unmanagedPayload = JSON.parse(unwireUnmanaged.stdout);
    assert.equal(unmanagedPayload.ok, false);
    assert.equal(unmanagedPayload.actions[0].conflict, true);
    assert.equal(await fs.readFile(path.join(destDir, 'keep.txt'), 'utf8'), 'do not delete');

    // Direct createDirLink refuses to overwrite without replaceExisting: true
    await assert.rejects(
      () => createDirLink(destDir, path.join(ROOT, 'skills')),
      /Refusing to overwrite existing destination/
    );
  } finally {
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('wire --unwire preserves files added or modified after wire --copy install', async () => {
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-wire-preserve-'));
  try {
    const installRes = runCli(['wire', '--apply', '--copy', '--harnesses', 'claude-code', '--home', fakeHome]);
    assert.equal(installRes.status, 0, installRes.stderr);

    const destDir = path.join(fakeHome, '.claude', 'skills-ai-agents_workbench');
    const addedRootFile = path.join(destDir, 'added-after-install.md');
    const addedNestedFile = path.join(destDir, 'custom-dir', 'note.txt');
    await fs.writeFile(addedRootFile, 'keep root addition\n', 'utf8');
    await fs.mkdir(path.dirname(addedNestedFile), { recursive: true });
    await fs.writeFile(addedNestedFile, 'keep nested addition\n', 'utf8');

    const unwireRes = runCli(['wire', '--unwire', '--harnesses', 'claude-code', '--home', fakeHome]);
    assert.equal(unwireRes.status, 0, unwireRes.stderr);
    const payload = JSON.parse(unwireRes.stdout);
    assert.equal(payload.ok, true);
    assert.equal(payload.actions[0].removed, true);
    assert.equal(payload.actions[0].status, 'removed-partial');
    assert.equal(payload.actions[0].directoryRemoved, false);
    assert.ok(payload.actions[0].preservedFiles.includes('added-after-install.md'));

    // Managed core skills & marker were removed while post-install user files survived
    await assert.rejects(() => fs.lstat(path.join(destDir, MANAGED_MARKER_FILE)), { code: 'ENOENT' });
    await assert.rejects(() => fs.lstat(path.join(destDir, 'project-initiation', 'SKILL.md')), { code: 'ENOENT' });
    assert.equal(await fs.readFile(addedRootFile, 'utf8'), 'keep root addition\n');
    assert.equal(await fs.readFile(addedNestedFile, 'utf8'), 'keep nested addition\n');
  } finally {
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('wire rejects reapply and link conversion without modifying a locally edited installation', async () => {
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-wire-conflict-'));
  try {
    const args = ['--harnesses', 'claude-code', '--home', fakeHome];
    const first = runCli(['wire', '--apply', '--copy', ...args]);
    assert.equal(first.status, 0, first.stderr);
    const dest = path.join(fakeHome, '.claude', 'skills-ai-agents_workbench');
    const skill = path.join(dest, 'project-initiation', 'SKILL.md');
    const unaffected = path.join(dest, 'workspace-bootstrap', 'SKILL.md');
    const marker = path.join(dest, MANAGED_MARKER_FILE);
    const [original, unaffectedContent, markerContent] = await Promise.all(
      [skill, unaffected, marker].map((file) => fs.readFile(file, 'utf8'))
    );
    await fs.appendFile(skill, 'Local edit\n');
    const reapply = runCli(['wire', '--apply', '--copy', ...args]);
    assert.equal(reapply.status, 1, reapply.stderr);
    assert.match(JSON.parse(reapply.stdout).actions[0].reason, /modified managed file/);
    const addition = path.join(dest, 'personal-note.txt');
    await fs.writeFile(addition, 'Keep me\n');
    const conflict = runCli(['wire', '--apply', ...args]);
    assert.equal(conflict.status, 1, conflict.stderr);
    assert.ok(JSON.parse(conflict.stdout).actions[0].preservedFiles.includes('personal-note.txt'));
    assert.equal(await fs.readFile(skill, 'utf8'), `${original}Local edit\n`);
    assert.equal(await fs.readFile(unaffected, 'utf8'), unaffectedContent);
    assert.equal(await fs.readFile(addition, 'utf8'), 'Keep me\n');
    assert.equal(await fs.readFile(marker, 'utf8'), markerContent);

    await fs.writeFile(skill, original);
    await fs.unlink(addition);
    const converted = runCli(['wire', '--apply', ...args]);
    assert.equal(converted.status, 0, converted.stderr);
    assert.equal(await fs.readFile(skill, 'utf8'), original);
    assert.ok(['junction', 'symlink', 'copy-fallback'].includes(JSON.parse(converted.stdout).actions[0].mode));
  } finally {
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('Codex wire installs individual skills, and unwire cleans the owned bundled path', async () => {
  const parent = await fs.realpath(os.tmpdir());
  const fakeHome = await fs.mkdtemp(path.join(parent, 'aiw-codex-upgrade-'));
  try {
    const args = ['--harnesses', 'codex', '--home', fakeHome];
    const bundled = path.join(fakeHome, '.codex', 'skills-ai-agents_workbench');
    const native = path.join(fakeHome, '.agents', 'skills');
    const personal = path.join(native, 'personal-skill', 'SKILL.md');
    await fs.mkdir(path.dirname(personal), { recursive: true });
    await fs.writeFile(personal, 'Keep this skill.\n');
    await createDirLink(bundled, path.join(ROOT, 'skills'));

    const applied = runCli(['wire', '--apply', '--copy', ...args]);
    assert.equal(applied.status, 0, applied.stderr);
    const actions = JSON.parse(applied.stdout).actions;
    assert.ok(actions.length > 1);
    assert.ok(actions.every((item) => path.dirname(item.destination) === native));
    assert.match(await fs.readFile(path.join(native, 'project-initiation', 'SKILL.md'), 'utf8'), /name: project-initiation/);
    assert.ok(await fs.lstat(bundled));

    const unwired = runCli(['wire', '--unwire', ...args]);
    assert.equal(unwired.status, 0, unwired.stderr);
    assert.equal(await fs.readFile(personal, 'utf8'), 'Keep this skill.\n');
    await assert.rejects(() => fs.lstat(bundled), { code: 'ENOENT' });
    await assert.rejects(() => fs.lstat(path.join(native, 'project-initiation')), { code: 'ENOENT' });
  } finally {
    assert.equal(path.dirname(await fs.realpath(fakeHome)), parent);
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('Codex wire refuses a redirected user skill root without changing its target', async () => {
  const parent = await fs.realpath(os.tmpdir());
  const fakeHome = await fs.mkdtemp(path.join(parent, 'aiw-codex-redirect-'));
  try {
    const redirected = path.join(fakeHome, 'other-library');
    await fs.mkdir(redirected);
    const result = await createDirLink(path.join(fakeHome, '.agents', 'skills'), redirected);
    assert.ok(['junction', 'symlink'].includes(result.mode));
    const attempt = runCli(['wire', '--apply', '--harnesses', 'codex', '--home', fakeHome]);
    assert.equal(attempt.status, 1);
    assert.match(JSON.parse(attempt.stdout).actions[0].reason, /must be a real directory/);
    assert.deepEqual(await fs.readdir(redirected), []);
  } finally {
    assert.equal(path.dirname(await fs.realpath(fakeHome)), parent);
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('createDirLink resolves relative targets through a symlinked parent', { skip: process.platform === 'win32' ? 'POSIX-only symlink depth check' : false }, async () => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-link-depth-'));
  try {
    const realParent = path.join(base, 'real', 'nested');
    await fs.mkdir(realParent, { recursive: true });
    const linkParent = path.join(base, 'link-parent');
    await fs.symlink(path.join('real', 'nested'), linkParent, 'dir');
    const target = path.join(base, 'target-skill');
    await fs.mkdir(target, { recursive: true });
    await fs.writeFile(path.join(target, 'SKILL.md'), 'name: regression\n', 'utf8');

    const linkPath = path.join(linkParent, 'skill');
    const result = await createDirLink(linkPath, target);
    assert.equal(result.mode, 'symlink');
    assert.equal(await fs.readFile(path.join(linkPath, 'SKILL.md'), 'utf8'), 'name: regression\n');
    assert.equal((await inspectManagedTarget(linkPath, { expectedSource: target })).exactLink, true);
  } finally {
    await fs.rm(base, { recursive: true, force: true });
  }
});
