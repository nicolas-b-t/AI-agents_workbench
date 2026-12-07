import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  getHarnessDefinition,
  HARNESS_DEFINITIONS,
  manualHarnessHint,
  TARGET_HARNESSES
} from '../core/harnesses/registry.mjs';
import { detectAll, detectHarnesses } from '../core/install/detect.mjs';
import { buildInstallCommands, buildInstallPlan } from '../core/install/plan.mjs';
import { handleJsonRpcLine } from '../core/lib/mcp-stdio.mjs';
import { createJobBroker } from '../core/install/gui/job-broker.mjs';
import { copyPayload, writeLocalConfig, runSync } from '../core/install/apply.mjs';
import { verifyInstall } from '../core/install/verify.mjs';
import { OPERATOR_LAYOUT } from '../core/lib/workspace-paths.mjs';
import { writeTextLF } from '../core/lib/fs-utils.mjs';
import { collectDirectoryInventory, readResolvedLinkTarget, normalizeComparePath } from '../core/lib/link-utils.mjs';
import { scaffoldProject } from '../core/scaffold/project.mjs';
import { buildDefaultGlobalConfig } from '../core/config/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function runMcpCall(serverPath, projectRoot, toolName, args, extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverPath, '--project-root', projectRoot], {
      cwd: projectRoot,
      env: { ...process.env, ...extraEnv },
      stdio: ['pipe', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    child.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
      const lines = stdout.trim().split(/\r?\n/).filter(Boolean);
      const hasReply = lines.some((line) => {
        try {
          return JSON.parse(line).id === 2;
        } catch {
          return false;
        }
      });
      if (hasReply && !settled) {
        settled = true;
        child.stdin.end();
      }
    });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));

    const msgs = [
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
      JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: toolName, arguments: args } })
    ];
    child.stdin.write(`${msgs.join('\n')}\n`);
  });
}

test('harness registry covers every TARGET_HARNESSES entry with complete metadata', () => {
  assert.equal(HARNESS_DEFINITIONS.length, TARGET_HARNESSES.length);
  for (const id of TARGET_HARNESSES) {
    const def = getHarnessDefinition(id);
    assert.ok(def, `Missing registry entry for ${id}`);
    assert.equal(typeof def.name, 'string');
    assert.ok(Array.isArray(def.commands));
    assert.ok(Array.isArray(def.detectConfigDirs) && def.detectConfigDirs.length > 0);
    assert.equal(typeof def.wireConfigDir, 'string');
    assert.equal(typeof def.promptCapBytes, 'number');
    assert.ok(def.models && typeof def.models === 'object');
    assert.ok(Array.isArray(def.localMcpOutput) && def.localMcpOutput.length === 2);
    assert.equal(typeof manualHarnessHint(id), 'string');
  }
});

test('detectHarnesses checks config directories synchronously and detects both .gemini/config and .gemini/antigravity', async () => {
  const tempHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-detect-home-'));
  try {
    const emptyRes = detectHarnesses(tempHome);
    for (const h of emptyRes) {
      assert.deepEqual(h.configDirs, [], `${h.id} reported nonexistent configDirs`);
    }
    const chatgptEmpty = emptyRes.find((h) => h.id === 'chatgpt');
    assert.equal(chatgptEmpty.detected, false);

    const modernDir = path.join(tempHome, '.gemini', 'config');
    const legacyDir = path.join(tempHome, '.gemini', 'antigravity');
    await fs.mkdir(modernDir, { recursive: true });
    const withModern = detectHarnesses(tempHome).find((h) => h.id === 'antigravity');
    assert.equal(withModern.detected, true);
    assert.deepEqual(withModern.configDirs, [modernDir]);

    await fs.mkdir(legacyDir, { recursive: true });
    const withBoth = detectHarnesses(tempHome).find((h) => h.id === 'antigravity');
    assert.deepEqual(withBoth.configDirs, [modernDir, legacyDir]);
  } finally {
    await fs.rm(tempHome, { recursive: true, force: true });
  }
});

test('buildInstallCommands uses node .aiw/core/cli.mjs consistently across all installed commands', () => {
  const cmds = buildInstallCommands(
    {
      dest: '/tmp/aiw-instance',
      payloadTotal: 42,
      globalConfig: true,
      wire: true,
      wireCopy: false,
      linkCli: true
    },
    'full'
  );
  const cliCmds = cmds.filter((c) => c.command.includes('core/cli.mjs'));
  assert.equal(cliCmds.length, 3);
  for (const item of cliCmds) {
    assert.match(item.command, /^node \.aiw\/core\/cli\.mjs /);
  }
});

test('job-broker enforces single-flight jobs, cancellation, snapshot, and Last-Event-ID SSE replay', () => {
  const broker = createJobBroker();
  assert.equal(broker.getSnapshot().status, 'idle');
  assert.equal(broker.cancel(), false);

  const handle = broker.start({ kind: 'install' });
  assert.equal(broker.isRunning(), true);
  assert.throws(() => broker.start({ kind: 'git' }), (err) => err.status === 409 && err.code === 'JOB_RUNNING');

  handle.emit({ type: 'phase', id: 'copy', status: 'start' });
  handle.emit({ type: 'log', level: 'info', message: 'step two' });
  const snap = broker.getSnapshot();
  assert.equal(snap.status, 'running');
  assert.equal(snap.events.length, 2);

  const written = [];
  const closeHandlers = [];
  const fakeReq = {
    headers: { 'last-event-id': '1' },
    on(evt, fn) { if (evt === 'close') closeHandlers.push(fn); }
  };
  const fakeRes = {
    writeHead() {},
    write(chunk) { written.push(chunk); },
    end() {}
  };
  broker.attachSse(fakeReq, fakeRes);
  const joined = written.join('');
  assert.equal(joined.includes('id: 1\n'), false);
  assert.equal(joined.includes('id: 2\n'), true);

  assert.equal(broker.cancel(), true);
  assert.equal(handle.job.controller.signal.aborted, true);
  handle.cancel('Installation cancelled');
  assert.equal(broker.getSnapshot().status, 'cancelled');
  assert.equal(broker.isRunning(), false);
  for (const fn of closeHandlers) fn();
});

test('scaffolding module policy blocks both direct scaffoldProject and workspace-ops MCP calls', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-scaffold-policy-'));
  const fakeHome = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-scaffold-home-'));
  const globalConfigPath = path.join(fakeHome, 'config.json');
  try {
    for (const entry of ['AGENTS.md', 'package.json', 'workspace.json', 'core']) {
      await fs.cp(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
    }
    const cfg = buildDefaultGlobalConfig();
    cfg.modules.scaffolding = { enabled: false };
    await fs.writeFile(globalConfigPath, `${JSON.stringify(cfg, null, 2)}\n`);

    await assert.rejects(
      () => scaffoldProject(dir, { slug: 'blocked-app', title: 'Blocked App', globalConfigPath }),
      /Module "scaffolding" is disabled/i
    );

    const mcpServer = path.join(ROOT, 'mcp', 'workspace-ops', 'server.mjs');
    const res = await runMcpCall(
      mcpServer,
      dir,
      'workspace_scaffold_project',
      { slug: 'blocked-app', title: 'Blocked App' },
      { AIW_GLOBAL_CONFIG: globalConfigPath }
    );
    assert.equal(res.code, 0, res.stderr);
    const lines = res.stdout.trim().split('\n').map((l) => JSON.parse(l));
    const callReply = lines.find((m) => m.id === 2);
    assert.equal(callReply.result.isError, true);
    assert.match(callReply.result.content[0].text, /Module "scaffolding" is disabled/i);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
    await fs.rm(fakeHome, { recursive: true, force: true });
  }
});

test('OPERATOR_LAYOUT, explicit verifyInstall testRunner seam, link-utils, and atomic writeTextLF work cleanly', async () => {
  assert.ok(OPERATOR_LAYOUT.emptyDirs.every((d) => OPERATOR_LAYOUT.allDirs.includes(d)));
  assert.ok(OPERATOR_LAYOUT.expectedTopLevel.includes('.aiw'));

  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-iter2b-'));
  try {
    const targetFile = path.join(temp, 'atomic.txt');
    assert.equal(await writeTextLF(targetFile, 'line one\r\nline two'), true);
    assert.equal(await writeTextLF(targetFile, 'line one\nline two\n', { ifChanged: true }), false);
    const dirEntries = await fs.readdir(temp);
    assert.deepEqual(dirEntries, ['atomic.txt']);

    const invDir = path.join(temp, 'inv');
    const linkTarget = path.join(temp, 'link-target');
    await fs.mkdir(invDir, { recursive: true });
    await fs.mkdir(linkTarget, { recursive: true });
    await fs.writeFile(path.join(invDir, 'keep.txt'), 'hello\n');
    await fs.writeFile(path.join(invDir, '.marker.json'), '{}\n');
    const linkPath = path.join(temp, 'my-link');
    fsSync.symlinkSync(linkTarget, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    assert.equal(await readResolvedLinkTarget(linkPath), normalizeComparePath(linkTarget));
    const inventory = await collectDirectoryInventory(invDir, { excludeFiles: ['.marker.json'] });
    assert.equal(inventory.length, 1);
    assert.equal(inventory[0].path, 'keep.txt');

    const dest = path.join(temp, 'installed-ws');
    const plan = await buildInstallPlan(ROOT, { dest, harnesses: ['codex'] });
    await copyPayload(plan);
    const local = await writeLocalConfig(plan);
    await runSync(plan);
    let runnerRoot = null;
    const verification = await verifyInstall(plan, {
      mode: 'full',
      localConfigWritten: local.written,
      testRunner: async (sysRoot) => {
        runnerRoot = sysRoot;
        return { ok: true, status: 0, detail: '' };
      }
    });
    assert.equal(verification.ok, true, JSON.stringify(verification.checks.filter((c) => !c.ok)));
    assert.equal(runnerRoot, plan.systemRoot);
    assert.equal(Object.hasOwn(plan, 'localConfigWritten'), false);
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
});

test('handleJsonRpcLine dispatches JSON-RPC in-process and detectAll runs async parallel probes', async () => {
  const ctx = {
    name: 'unit-mcp',
    version: '1.0.0',
    projectRoot: ROOT,
    tools: [
      {
        name: 'echo_tool',
        description: 'Echoes text',
        inputSchema: {
          type: 'object',
          required: ['text'],
          properties: { text: { type: 'string' } },
          additionalProperties: false
        },
        handler: async (args) => ({ echoed: args.text })
      }
    ]
  };
  assert.equal(await handleJsonRpcLine('', ctx), null);
  assert.equal(await handleJsonRpcLine(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }), ctx), null);
  const badId = await handleJsonRpcLine(JSON.stringify({ jsonrpc: '2.0', id: null, method: 'ping' }), ctx);
  assert.equal(badId.error.code, -32600);
  const invalidArg = await handleJsonRpcLine(
    JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo_tool', arguments: {} } }),
    ctx
  );
  assert.equal(invalidArg.error.code, -32602);
  const okReply = await handleJsonRpcLine(
    JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'echo_tool', arguments: { text: 'hi' } } }),
    ctx
  );
  assert.deepEqual(JSON.parse(okReply.result.content[0].text), { echoed: 'hi' });

  const detection = await detectAll();
  assert.equal(detection.node.ok, true);
  assert.equal(typeof detection.git.installed, 'boolean');
  assert.equal(detection.harnesses.length, TARGET_HARNESSES.length);
});
