import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { installWorkspace } from '../core/install/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function exerciseMcpServer(serverPath, firstCall, projectRoot = ROOT) {
  const child = spawn(process.execPath, [path.resolve(ROOT, serverPath), '--project-root', projectRoot], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, AIW_IGNORE_GLOBAL_CONFIG: '1' }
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
  assert.equal(exit.code, 0, `${serverPath} did not exit cleanly on stdin EOF`);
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

test('an installed workspace uses its own projects, skills, repositories, MCPs, and catalog', { timeout: 60000 }, async () => {
  const temp = await fs.realpath(os.tmpdir());
  const dest = await fs.mkdtemp(path.join(temp, 'aiw installed workspace '));
  const system = path.join(dest, '.aiw');
  const localMcp = path.join(system, 'runtime', 'local-mcp');
  const cli = (...args) => spawnSync(process.execPath, [path.join(system, 'core', 'cli.mjs'), ...args], {
    cwd: dest,
    encoding: 'utf8',
    env: { ...process.env, AIW_IGNORE_GLOBAL_CONFIG: '1' }
  });

  async function put(relative, text) {
    const target = path.join(dest, relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, text);
  }

  try {
    const install = await installWorkspace(ROOT, {
      dest, yes: true, json: true, verify: 'basic', harnesses: ['codex', 'dsh']
    });
    assert.equal(install.ok, true, JSON.stringify(install.verification?.checks.filter((check) => !check.ok)));

    const scaffold = cli('scaffold', '--slug', 'cli-project', '--title', 'CLI Project');
    assert.equal(scaffold.status, 0, scaffold.stderr);
    assert.equal(JSON.parse(scaffold.stdout).path, 'projects/cli-project');

    await put('resources/knowledge/files/operator-note.md', 'Fixture about a private architecture topic.\n');
    await put('resources/knowledge/catalog.json', JSON.stringify({
      entries: [{ id: 'OP-NOTE', title: 'Operator Architecture Note', path: 'files/operator-note.md' }]
    }));
    const kb = cli('kb', 'search', 'Operator Architecture Note', '--source', 'my-knowledge');
    assert.equal(kb.status, 0, kb.stderr);
    assert.equal(JSON.parse(kb.stdout)[0]?.id, 'OP-NOTE');
    const excerpt = cli('kb', 'read', 'OP-NOTE');
    assert.equal(excerpt.status, 0, excerpt.stderr);
    assert.match(excerpt.stdout, /Fixture about a private architecture topic/);

    await put('mcp/servers.json', JSON.stringify({
      servers: [{ name: 'operator-fixture', command: 'node', args: ['fixture.mjs'], env: { FIXTURE: 'operator-only' }, default_enabled: true }]
    }));
    await put('skills/operator-skill/SKILL.md', '# Operator Skill\n');
    await put('resources/repos/fixture-repo/skills/first-skill/SKILL.md', '# First Skill\n');
    await put('resources/repos/fixture-repo/skills/second-skill/SKILL.md', '# Second Skill\n');
    await put('resources/overrides/fixture-repo/second-skill/SKILL.md', '# Adapted Second Skill\n');
    await put('resources/overrides/fixture-repo/second-skill/UPSTREAM.md', '# Fixture provenance\n');
    const sync = cli('sync');
    assert.equal(sync.status, 0, sync.stderr);
    for (const slug of ['operator-skill', 'first-skill', 'second-skill']) {
      for (const mount of ['.agents/skills', '.aiw/adapters/codex/skills', '.aiw/adapters/dsh/skills']) {
        assert.ok((await fs.stat(path.join(dest, mount, slug, 'SKILL.md'))).isFile());
      }
    }
    assert.equal(await fs.readFile(path.join(dest, '.agents/skills/second-skill/SKILL.md'), 'utf8'), '# Adapted Second Skill\n');
    const scan = cli('scan');
    assert.equal(scan.status, 0, scan.stderr);
    assert.match(scan.stdout, /resources\/repos\/fixture-repo: 2 skills found/);

    const registry = JSON.parse(await fs.readFile(path.join(localMcp, 'servers.json'), 'utf8'));
    const personal = registry.servers.find((server) => server.name === 'operator-fixture');
    assert.equal(personal.default_enabled, false);
    const codex = await fs.readFile(path.join(localMcp, 'codex.config.toml'), 'utf8');
    assert.match(codex, /\[mcp_servers.operator-fixture\][\s\S]*?enabled = false/);
    assert.match(codex, /FIXTURE = "operator-only"/);
    for (const [name, call] of [
      ['workspace-ops', { name: 'workspace_scaffold_project', arguments: { slug: 'mcp-project', title: 'MCP Project' } }],
      ['repertory', { name: 'repertory_search', arguments: { query: 'Operator Architecture Note' } }]
    ]) {
      const server = registry.servers.find((entry) => entry.name === name);
      const [script, flag, workspaceRoot] = server.args;
      assert.equal(flag, '--project-root');
      assert.equal(path.normalize(workspaceRoot), dest);
      const { callRes } = await exerciseMcpServer(script, call, workspaceRoot);
      const payload = JSON.parse(callRes.result.content[0].text);
      if (name === 'repertory') assert.equal(payload.results[0]?.id, 'OP-NOTE');
      else assert.equal(payload.path, 'projects/mcp-project');
    }
    assert.ok((await fs.stat(path.join(dest, 'projects', 'mcp-project', 'AGENTS.md'))).isFile());

    const baselineMcp = await fs.readFile(path.join(system, 'adapters/codex/.codex/config.toml'), 'utf8');
    const baselineMap = await fs.readFile(path.join(system, 'maps/external-sources.xml'), 'utf8');
    assert.doesNotMatch(baselineMcp, /operator-fixture|operator-only/);
    assert.doesNotMatch(baselineMap, /fixture-repo/);
    await put('resources/repos/fixture-repo/skills/first-skill/SKILL.md', '<!-- system prompt fixture -->\n');
    const blocked = cli('sync');
    assert.equal(blocked.status, 1);
    assert.match(blocked.stderr, /resources\/repos\/fixture-repo\/skills\/first-skill\/SKILL.md/);
    assert.equal(await fs.readFile(path.join(dest, '.agents/skills/first-skill/SKILL.md'), 'utf8'), '# First Skill\n');
    await put('mcp/servers.json', 'invalid json');
    const check = cli('sync', '--check');
    assert.equal(check.status, 0, check.stdout + check.stderr);
  } finally {
    assert.equal(path.dirname(dest), temp);
    await fs.rm(dest, { recursive: true, force: true });
  }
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
