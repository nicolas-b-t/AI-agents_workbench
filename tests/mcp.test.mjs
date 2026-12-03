import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function exerciseMcpServer(serverRelPath, firstCall, projectRoot = ROOT) {
  const child = spawn('node', [path.join(ROOT, serverRelPath), '--project-root', projectRoot], {
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const rl = readline.createInterface({ input: child.stdout });
  const lines = [];
  let waitResolve = null;

  rl.on('line', (line) => {
    lines.push(JSON.parse(line));
    if (waitResolve) {
      const r = waitResolve;
      waitResolve = null;
      r();
    }
  });

  async function rpc(id, method, params = {}) {
    const startCount = lines.length;
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    while (lines.length === startCount) {
      await new Promise((resolve) => {
        waitResolve = resolve;
      });
    }
    return lines[lines.length - 1];
  }

  const initRes = await rpc(1, 'initialize', { protocolVersion: '2024-11-05' });
  assert.ok(initRes.result?.serverInfo?.name);

  const listRes = await rpc(2, 'tools/list');
  const tools = listRes.result?.tools || [];

  const callRes = await rpc(3, 'tools/call', firstCall);
  assert.equal(callRes.error, undefined);
  assert.ok(Array.isArray(callRes.result?.content));

  const exitPromise = new Promise((resolve) => {
    child.on('exit', (code, signal) => resolve({ code, signal }));
  });

  child.stdin.end();
  const exit = await exitPromise;
  rl.close();
  assert.equal(exit.code, 0, `${serverRelPath} did not exit cleanly on stdin EOF`);
  return { tools, callRes };
}

test('all 3 isolated MCP stdio servers advertise 8 tools total and exit cleanly on EOF', async () => {
  const rep = await exerciseMcpServer('mcp/repertory/server.mjs', {
    name: 'repertory_search',
    arguments: { query: 'SSDF', limit: 2 }
  });
  const ops = await exerciseMcpServer('mcp/workspace-ops/server.mjs', {
    name: 'workspace_run_audit',
    arguments: { portability: true }
  });
  const sec = await exerciseMcpServer('mcp/sec-scanner/server.mjs', {
    name: 'sec_scan_secrets',
    arguments: { target: 'skills' }
  });

  assert.equal(rep.tools.length, 3);
  assert.equal(ops.tools.length, 2);
  assert.equal(sec.tools.length, 3);
  assert.equal(rep.tools.length + ops.tools.length + sec.tools.length, 8);

  const searchPayload = JSON.parse(rep.callRes.result.content[0].text);
  assert.ok(searchPayload.results.some((r) => r.id === 'DEMO-005'));
});

test('workspace scaffold MCP accepts a Markdown brief', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'aiw-mcp-brief-'));
  try {
    await fs.writeFile(path.join(root, 'brief.md'), 'Goal: index public references.\n');
    const { tools, callRes } = await exerciseMcpServer('mcp/workspace-ops/server.mjs', {
      name: 'workspace_scaffold_project',
      arguments: { slug: 'sample', title: 'Sample', briefPath: 'brief.md' }
    }, root);
    const scaffold = tools.find((tool) => tool.name === 'workspace_scaffold_project');
    assert.equal(scaffold.inputSchema.properties.briefPath.type, 'string');
    assert.ok(!scaffold.inputSchema.required.includes('briefPath'));
    const { path: projectPath } = JSON.parse(callRes.result.content[0].text);
    const plan = await fs.readFile(path.join(root, projectPath, 'docs/initiation/initiation-plan.md'), 'utf8');
    assert.match(plan, /## Confirmed Interview\n\nGoal: index public references\./);
  } finally {
    assert.equal(path.dirname(root), os.tmpdir());
    await fs.rm(root, { recursive: true, force: true });
  }
});
