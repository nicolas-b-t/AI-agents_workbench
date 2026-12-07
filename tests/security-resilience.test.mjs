import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startGuiServer } from '../core/install/gui/server.mjs';
import { createJobBroker } from '../core/install/gui/job-broker.mjs';
import { runCommandAsync } from '../core/install/command.mjs';
import { applyManagedCopy } from '../core/lib/link-utils.mjs';
import { scanSecretsInTarget } from '../core/security/scanner.mjs';
import { scanExternalSources } from '../core/sources/loader.mjs';
import { scaffoldProject } from '../core/scaffold/project.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runMcpScript(serverPath, projectRoot, linesToSend, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverPath, '--project-root', projectRoot], {
      cwd: projectRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => {
      const replies = stdout
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      resolve({ code, replies, stderr });
    });

    child.stdin.write(`${linesToSend.map((m) => JSON.stringify(m)).join('\n')}\n`);
    child.stdin.end();
  });
}

test('MCP stdio validates JSON-RPC framing, rejects unknown schema args, and drains in-flight calls on EOF', async () => {
  const mcpServer = path.join(ROOT, 'mcp', 'workspace-ops', 'server.mjs');
  const res = await runMcpScript(mcpServer, ROOT, [
    null,
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: {
        name: 'workspace_scaffold_project',
        arguments: { slug: 'bad-test', title: 'Bad Test', ignoreGlobal: true }
      }
    },
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'workspace_run_audit',
        arguments: { portability: true }
      }
    }
  ]);

  assert.equal(res.code, 0, res.stderr);
  assert.equal(res.replies.length, 4);
  assert.equal(res.replies[0].error.code, -32600);
  assert.equal(res.replies[1].id, 1);
  assert.ok(res.replies[1].result.serverInfo);

  const schemaErr = res.replies.find((m) => m.id === 2);
  assert.equal(schemaErr.error.code, -32602);
  assert.match(schemaErr.error.message, /Unknown argument: ignoreGlobal/);

  const drainedCall = res.replies.find((m) => m.id === 3);
  assert.ok(drainedCall?.result?.content?.[0]?.text);

  const badIdRes = await runMcpScript(mcpServer, ROOT, [
    { jsonrpc: '2.0', id: null, method: 'initialize', params: {} },
    { jsonrpc: '2.0', id: true, method: 'ping', params: {} }
  ]);
  assert.equal(badIdRes.replies.length, 2);
  assert.equal(badIdRes.replies[0].error.code, -32600);
  assert.equal(badIdRes.replies[1].error.code, -32600);
});

test('GUI rejects invalid harnesses/verify, cross-site API GETs, and out-of-scope open-folder paths', async () => {
  const server = await startGuiServer({ sourceRoot: ROOT, port: 0, open: false, idleMs: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const url = (route) => `${base}${route}${route.includes('?') ? '&' : '?'}token=${server.token}`;
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-gui-sec-'));
  try {
    const badHarness = await fetch(url('/api/validate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aiw-token': server.token },
      body: JSON.stringify({ dest: path.join(temp, 'out'), harnesses: ['typo'], verify: 'none' })
    });
    assert.equal(badHarness.status, 400);

    const badVerify = await fetch(url('/api/validate'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aiw-token': server.token },
      body: JSON.stringify({ dest: path.join(temp, 'out'), harnesses: ['codex'], verify: 'invalid' })
    });
    assert.equal(badVerify.status, 400);
    assert.equal((await badVerify.json()).code, 'INVALID_VERIFY_MODE');

    const crossSite = await fetch(url('/api/state'), {
      headers: { 'Sec-Fetch-Site': 'cross-site' }
    });
    assert.equal(crossSite.status, 403);
    assert.equal((await crossSite.json()).code, 'CROSS_SITE_BLOCKED');

    const forbiddenOpen = await fetch(url('/api/open-folder'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aiw-token': server.token },
      body: JSON.stringify({ path: temp })
    });
    assert.equal(forbiddenOpen.status, 403);
    assert.equal((await forbiddenOpen.json()).code, 'FORBIDDEN_PATH');

    const nullOpen = await fetch(url('/api/open-folder'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-aiw-token': server.token },
      body: 'null'
    });
    assert.equal(nullOpen.status, 400);
    assert.equal((await nullOpen.json()).code, 'INVALID_PATH');

    const badCookieRes = await fetch(url('/api/state'), {
      headers: { Cookie: 'other=%ZZ%bad; aiw_token=wrong' }
    });
    assert.equal(badCookieRes.status, 200);
  } finally {
    await server.close();
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('job-broker caps retained events and replays from 0 on non-numeric Last-Event-ID', () => {
  const broker = createJobBroker({ maxReplayEvents: 2 });
  const handle = broker.start({ kind: 'install' });
  handle.emit({ type: 'log', level: 'info', message: 'one' });
  handle.emit({ type: 'log', level: 'info', message: 'two' });
  handle.emit({ type: 'log', level: 'info', message: 'three' });

  const snap = broker.getSnapshot();
  assert.equal(snap.events.length, 2);
  assert.equal(snap.events[0].message, 'two');
  assert.equal(snap.events[1].message, 'three');

  const chunks = [];
  let closeFn;
  broker.attachSse(
    { headers: { 'last-event-id': 'not-a-number' }, on(e, fn) { if (e === 'close') closeFn = fn; } },
    { writeHead() {}, write(c) { chunks.push(c); }, end() {} }
  );
  const sseText = chunks.join('');
  assert.equal(sseText.includes('"two"'), true);
  assert.equal(sseText.includes('"three"'), true);
  closeFn?.();
});

test('scanner inspects .ps1/.py files and loader blocks symlinks inside overrides', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-sec-scan-'));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-sec-outside-'));
  try {
    for (const entry of ['AGENTS.md', 'package.json', 'workspace.json', 'skills', 'agents']) {
      await fs.cp(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
    }
    const ovItem = path.join(dir, 'overrides', 'ext-repo', 'my-skill');
    await fs.mkdir(ovItem, { recursive: true });
    await fs.writeFile(path.join(ovItem, 'UPSTREAM.md'), '# Upstream\n');
    await fs.writeFile(path.join(ovItem, 'SKILL.md'), '---\nname: my-skill\ndescription: test\n---\n');
    await fs.writeFile(path.join(ovItem, 'helper.ps1'), 'Write-Output "ok"\n');
    await fs.writeFile(path.join(ovItem, 'leak.py'), 'api_key = "supersecretvalue123"\n');

    const sec = await scanSecretsInTarget(dir, 'overrides/ext-repo/my-skill');
    assert.equal(sec.findings.some((f) => f.ruleId === 'SEC-001' && f.file.endsWith('leak.py')), true);

    await fs.writeFile(path.join(ovItem, 'leak.py'), 'print("clean")\n');
    const linkPath = path.join(ovItem, 'linked-outside');
    fsSync.symlinkSync(outside, linkPath, process.platform === 'win32' ? 'junction' : 'dir');

    const scan = await scanExternalSources(dir);
    assert.equal(scan.ok, false);
    assert.equal(scan.securityFindings.some((f) => f.ruleId === 'SEC-SYMLINK' && f.file.includes('overrides/')), true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test('scaffoldProject rejects newline injection in title and root targetDir', async () => {
  await assert.rejects(
    () => scaffoldProject(ROOT, { slug: 'ok-slug', title: 'Bad\n# Injected' }),
    /Missing or invalid project title/
  );
  await assert.rejects(
    () => scaffoldProject(ROOT, { slug: 'ok-slug', title: 'Valid Title', targetDir: '.' }),
    /Choose a target directory inside a workspace subfolder/
  );
});

test('scanner flags oversized text files fail-closed and runCommandAsync settles on abort', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-oversized-'));
  try {
    const bigFile = path.join(dir, 'big.md');
    await fs.writeFile(bigFile, 'a'.repeat(2 * 1024 * 1024 + 64));
    const res = await scanSecretsInTarget(dir, '.');
    assert.equal(res.findings.some((f) => f.ruleId === 'SEC-OVERSIZED'), true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }

  const controller = new AbortController();
  setTimeout(() => controller.abort(), 150);
  const cmdRes = await runCommandAsync(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], {
    timeoutMs: 10000,
    signal: controller.signal
  });
  assert.equal(cmdRes.ok, false);
  assert.equal(cmdRes.aborted, true);
});

test('scanner catches snake_case secrets & extensionless keys without SEC-003 cross-comment false positives', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-sec-regex-'));
  try {
    await fs.writeFile(path.join(dir, 'config.py'), 'db_password = "supersecretvalue123"\n');
    await fs.writeFile(path.join(dir, 'id_rsa'), '-----BEGIN RSA PRIVATE KEY-----\nABC\n');
    await fs.writeFile(
      path.join(dir, 'readme.md'),
      '<!-- benign one -->\nNormal prose mentioning system prompt safely.\n<!-- benign two -->\n'
    );
    const res = await scanSecretsInTarget(dir, '.');
    assert.equal(res.findings.some((f) => f.ruleId === 'SEC-001' && f.file === 'config.py'), true);
    assert.equal(res.findings.some((f) => f.ruleId === 'SEC-002' && f.file === 'id_rsa'), true);
    assert.equal(res.findings.some((f) => f.ruleId === 'SEC-003'), false);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('job-broker ignores post-completion emits and applyManagedCopy rejects source symlinks', async () => {
  const broker = createJobBroker();
  const handle = broker.start({ kind: 'install' });
  handle.complete({ ok: true }, { type: 'done', ok: true });
  assert.equal(handle.emit({ type: 'log', level: 'info', message: 'late' }), null);
  assert.equal(broker.getSnapshot().events.length, 1);

  const srcDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-copy-src-'));
  const destDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-copy-dst-'));
  const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-copy-out-'));
  try {
    await fs.writeFile(path.join(srcDir, 'ok.txt'), 'ok\n');
    fsSync.symlinkSync(outside, path.join(srcDir, 'bad-link'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(() => applyManagedCopy(destDir, srcDir), /Refusing to copy symlink/);
  } finally {
    await fs.rm(srcDir, { recursive: true, force: true });
    await fs.rm(destDir, { recursive: true, force: true });
    await fs.rm(outside, { recursive: true, force: true });
  }
});

test('scanner resists ReDoS, skips >2 MiB binary sniff files, and still flags oversized text files', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-sec-redos-'));
  try {
    await fs.writeFile(
      path.join(dir, 'redos.md'),
      `${'_'.repeat(50000)}\n${'<!--'.repeat(20000)}\n`
    );
    const binBuf = Buffer.alloc(2 * 1024 * 1024 + 64, 0x41);
    binBuf[0] = 0x00;
    await fs.writeFile(path.join(dir, 'asset.sqlite'), binBuf);
    await fs.writeFile(path.join(dir, 'notes.dat'), Buffer.alloc(2 * 1024 * 1024 + 64, 0x78));

    const start = performance.now();
    const res = await scanSecretsInTarget(dir, '.');
    const elapsedMs = performance.now() - start;

    assert.equal(elapsedMs < 1500, true, `Expected linear scan time, got ${elapsedMs.toFixed(1)}ms`);
    assert.equal(res.findings.some((f) => f.file === 'redos.md'), false);
    assert.equal(res.findings.some((f) => f.file === 'asset.sqlite'), false);
    assert.equal(res.findings.some((f) => f.file === 'notes.dat' && f.ruleId === 'SEC-OVERSIZED'), true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('runCommandAsync closes child stdin immediately and GUI idle timer stays healthy during active jobs', async () => {
  const cmdRes = await runCommandAsync(
    process.execPath,
    ['-e', "process.stdin.resume(); process.stdin.on('end', () => process.exit(0));"],
    { timeoutMs: 3000 }
  );
  assert.equal(cmdRes.ok, true);
  assert.equal(cmdRes.timedOut, false);
  assert.equal(cmdRes.exitCode, 0);

  const destParent = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-gui-idle-'));
  const server = await startGuiServer({
    sourceRoot: ROOT,
    open: false,
    idleMs: 120,
    openFolder: () => ({ ok: true })
  });
  try {
    const dest = path.join(destParent, 'workbench');
    const started = await fetch(`http://127.0.0.1:${server.port}/api/install?token=${server.token}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dest, harnesses: ['codex'], verify: 'none', linkCli: false })
    });
    assert.equal(started.status, 202);

    let snapshot = null;
    const deadline = Date.now() + 20000;
    while (Date.now() < deadline) {
      const resp = await fetch(`http://127.0.0.1:${server.port}/api/result?token=${server.token}`);
      snapshot = await resp.json();
      if (snapshot.status !== 'running' && snapshot.status !== 'idle') break;
      await new Promise((r) => setTimeout(r, 80));
    }
    assert.equal(snapshot?.status, 'done', snapshot?.error ?? '');
    assert.equal(snapshot?.result?.ok, true);
  } finally {
    await server.close();
    await fs.rm(destParent, { recursive: true, force: true });
  }
});
