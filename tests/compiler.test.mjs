import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generateOutputsMap, syncWorkspace } from '../core/compiler/index.mjs';
import { validateBasicXml } from '../core/lib/xml-map.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('6-harness compiler obeys exact platform schema constraints', async () => {
  const { outputs } = await generateOutputsMap(ROOT);
  const rootInstructions = await fs.readFile(path.join(ROOT, 'AGENTS.md'), 'utf8');
  assert.ok(Buffer.byteLength(rootInstructions) < 1500);
  assert.match(rootInstructions, /First local setup[\s\S]*docs\/onboarding-operator\.md[\s\S]*node --version[\s\S]*below 22[\s\S]*node core\/cli\.mjs sync[\s\S]*only on request[\s\S]*On failure/);
  assert.equal(await fs.readFile(path.join(ROOT, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
  for (const file of [
    'adapters/antigravity/rules/AGENTS.md',
    ...['claude-code', 'codex', 'opencode', 'dsh', 'chatgpt'].map((name) => `adapters/${name}/AGENTS.md`)
  ]) {
    assert.equal(outputs[file], rootInstructions, file);
  }

  // Antigravity: strict plugin.json without components/_generated
  const agPlugin = JSON.parse(outputs['adapters/antigravity/.antigravity-plugin/plugin.json']);
  assert.equal('components' in agPlugin, false);
  assert.equal('_generated' in agPlugin, false);
  const agMcp = JSON.parse(outputs['adapters/antigravity/mcp_config.json']);
  assert.equal(agMcp.mcpServers.repertory.default_enabled, false);

  // Claude Code: explicit agent file paths array + @AGENTS.md
  const ccPlugin = JSON.parse(outputs['adapters/claude-code/.claude-plugin/plugin.json']);
  assert.ok(Array.isArray(ccPlugin.agents));
  assert.ok(ccPlugin.agents.every((a) => a.startsWith('./agents/') && a.endsWith('.md')));
  assert.equal(outputs['adapters/claude-code/CLAUDE.md'], '@AGENTS.md\n');
  const ccMcp = JSON.parse(outputs['adapters/claude-code/.mcp.json']);
  assert.equal(ccMcp.mcpServers.repertory.type, 'stdio');

  // Codex: TOML MCP config + shell_tool = false for read-only agent
  assert.match(outputs['adapters/codex/.codex/config.toml'], /enabled = false/);
  assert.doesNotMatch(outputs['adapters/codex/.codex/config.toml'], /untrusted/);
  assert.match(outputs['adapters/codex/.codex/agents/workspace-auditor.toml'], /shell_tool = false/);

  // OpenCode V2: schema + disabled: true + plural agents permissions
  const ocCfg = JSON.parse(outputs['adapters/opencode/opencode.json']);
  assert.equal(ocCfg.$schema, 'https://opencode.ai/config.json');
  assert.equal(ocCfg.mcp.servers.repertory.disabled, true);
  assert.match(outputs['adapters/opencode/.opencode/agents/workspace-auditor.md'], /edit: deny/);

  // DeepSeek Harness: Cordis YAML, NO mcp.servers.json
  assert.equal('adapters/dsh/mcp.servers.json' in outputs, false);
  assert.match(outputs['adapters/dsh/cordis.patch.yml'], /@deepseek-ai\/dsh-mcp-manager\/server/);
  assert.ok('adapters/dsh/skills/project-initiation/SKILL.md' in outputs);

  // ChatGPT: flattened plugin.json without agents/skills arrays + requires_local_executor
  const gptPlugin = JSON.parse(outputs['adapters/chatgpt/plugin.json']);
  assert.equal('agents' in gptPlugin, false);
  assert.equal('skills' in gptPlugin, false);
  assert.equal(gptPlugin.extensions['com.openai'].requires_local_executor, true);

  // 3 lean XML maps exist and validate
  for (const mapFile of ['maps/workspace.xml', 'maps/mcp-servers.xml', 'maps/external-sources.xml']) {
    assert.ok(mapFile in outputs, `Missing ${mapFile}`);
    assert.equal(validateBasicXml(outputs[mapFile]), true);
  }
  assert.equal('maps/skills.xml' in outputs, false);
});

test('sync --check reports zero drift', async () => {
  const check = await syncWorkspace(ROOT, { check: true });
  assert.equal(check.ok, true, JSON.stringify(check.diffs));
  assert.equal(check.diffs.length, 0);
});

test('first-time local setup needs only sync and preserves a local skill on reapply', async () => {
  const tempRoot = await fs.realpath(os.tmpdir());
  const dir = await fs.mkdtemp(path.join(tempRoot, 'awa-first-setup-'));
  try {
    for (const entry of ['AGENTS.md', 'package.json', 'workspace.json', 'core', 'agents', 'skills', 'mcp', 'demo-kb']) {
      await fs.cp(path.join(ROOT, entry), path.join(dir, entry), { recursive: true });
    }
    const run = (...args) => execFileSync(process.execPath, ['core/cli.mjs', ...args], { cwd: dir, encoding: 'utf8' });
    const mount = path.join(dir, '.agents', 'skills');
    await assert.rejects(() => fs.lstat(mount), { code: 'ENOENT' });
    assert.match(run(), /First local setup \(Node\.js 22\+\):\s+node core\/cli\.mjs sync/);
    assert.match(run('sync'), /updated \d+ skill mounts/);
    const initialEntries = await fs.readdir(mount);
    assert.ok(initialEntries.includes('workspace-bootstrap'));
    assert.ok(JSON.parse(run('kb', 'search', 'SSDF', '--limit', '5')).some((entry) => entry.source === 'demo-kb'));

    const localSkill = path.join(mount, 'personal-skill', 'SKILL.md');
    await fs.mkdir(path.dirname(localSkill));
    await fs.writeFile(localSkill, 'Keep this local edit.\n');
    const trackedFile = path.join(dir, 'adapters', 'codex', 'AGENTS.md');
    const before = await fs.stat(trackedFile);
    assert.match(run('sync'), /wrote 0 tracked files and 0 local files, updated 0 skill mounts/);
    assert.equal((await fs.stat(trackedFile)).mtimeMs, before.mtimeMs);
    assert.deepEqual((await fs.readdir(mount)).sort(), [...initialEntries, 'personal-skill'].sort());
    assert.equal(await fs.readFile(localSkill, 'utf8'), 'Keep this local edit.\n');
    assert.match(run('sync', '--check'), /sync --check: OK/);
    for (const entry of ['node_modules', 'workspace.local.json', '.agents/local-mcp']) {
      await assert.rejects(() => fs.lstat(path.join(dir, entry)), { code: 'ENOENT' });
    }
  } finally {
    const resolved = await fs.realpath(dir);
    assert.equal(path.dirname(resolved), tempRoot);
    assert.ok(path.basename(resolved).startsWith('awa-first-setup-'));
    await fs.rm(resolved, { recursive: true, force: true });
  }
});

test('personal workspace.local.json MCP servers never leak into tracked adapters or maps', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'awa-local-mcp-'));
  try {
    await fs.mkdir(path.join(tmpDir, 'skills', 'project-initiation'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'agents', 'workspace-auditor'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'mcp', 'repertory'), { recursive: true });

    await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# Temp Workspace\n');
    await fs.writeFile(
      path.join(tmpDir, 'workspace.json'),
      JSON.stringify({
        schemaVersion: 'workspace/5',
        name: 'tmp-ws',
        version: '1.0.0',
        harnesses: { enabled: ['antigravity', 'claude-code', 'codex', 'opencode', 'dsh', 'chatgpt'] },
        auditing: {
          automaticRoutineAudits: false,
          perRepertoryRules: false,
          repertoryHashing: false,
          repertoryVisualVerification: false
        },
        mcp: { defaultEnabled: false, serversDir: './mcp' }
      }, null, 2)
    );
    await fs.writeFile(
      path.join(tmpDir, 'skills', 'project-initiation', 'SKILL.md'),
      '---\nname: project-initiation\ndescription: init skill\n---\nBody\n'
    );
    await fs.writeFile(
      path.join(tmpDir, 'agents', 'workspace-auditor', 'AGENT.md'),
      '---\nname: workspace-auditor\ndescription: audit agent\nmodelTier: balanced\nreadOnly: true\n---\nBody\n'
    );
    await fs.writeFile(
      path.join(tmpDir, 'mcp', 'repertory', 'mcp.json'),
      JSON.stringify({
        name: 'repertory',
        version: '1.0.0',
        transport: 'stdio',
        default_enabled: false,
        command: 'node',
        args: ['./mcp/repertory/server.mjs', '--project-root', '${PROJECT_ROOT}'],
        tools: ['repertory_search']
      }, null, 2)
    );
    await fs.writeFile(
      path.join(tmpDir, 'workspace.local.json'),
      JSON.stringify({
        mcp: {
          servers: [
            {
              name: 'personal-secret-mcp',
              command: 'node',
              args: ['--token=LOCAL_SECRET_DO_NOT_COMMIT', '/private/path/db']
            }
          ]
        }
      }, null, 2)
    );

    const { outputs, localOutputs } = await generateOutputsMap(tmpDir);
    for (const [relPath, content] of Object.entries(outputs)) {
      assert.doesNotMatch(content, /personal-secret-mcp/, `Leaked server name into tracked ${relPath}`);
      assert.doesNotMatch(content, /LOCAL_SECRET_DO_NOT_COMMIT/, `Leaked secret arg into tracked ${relPath}`);
      assert.doesNotMatch(content, /\/private\/path\/db/, `Leaked private path into tracked ${relPath}`);
    }

    assert.ok('.agents/local-mcp/servers.json' in localOutputs);
    assert.ok('.agents/local-mcp/codex.config.toml' in localOutputs);

    const synced = await syncWorkspace(tmpDir, { copyLinks: true });
    assert.equal(synced.ok, true);
    assert.ok(synced.writtenLocalFiles >= 2);

    const unchanged = await syncWorkspace(tmpDir, { copyLinks: true });
    assert.equal(unchanged.writtenFiles, 0);
    assert.equal(unchanged.writtenLocalFiles, 0);
    assert.equal(unchanged.changedMounts, 0);

    const check = await syncWorkspace(tmpDir, { check: true });
    assert.equal(check.ok, true, JSON.stringify(check.diffs));

    const localServers = await fs.readFile(path.join(tmpDir, '.agents', 'local-mcp', 'servers.json'), 'utf8');
    assert.match(localServers, /personal-secret-mcp/);

    // Removing workspace.local.json cleans up gitignored .agents/local-mcp on next sync
    await fs.rm(path.join(tmpDir, 'workspace.local.json'));
    await syncWorkspace(tmpDir, { copyLinks: true });
    await assert.rejects(
      () => fs.lstat(path.join(tmpDir, '.agents', 'local-mcp')),
      { code: 'ENOENT' }
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});
