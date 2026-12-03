import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureWithinRoot, exists, normalizeLF, readTextLF, writeJsonLF, writeTextLF } from '../lib/fs-utils.mjs';
import { renderXmlDocument } from '../lib/xml-map.mjs';
import { HARNESS_PROMPT_CAPS_BYTES } from './capabilities.mjs';
import { emitAntigravity } from './emitters/antigravity.mjs';
import { emitClaudeCode } from './emitters/claude-code.mjs';
import { emitCodex } from './emitters/codex.mjs';
import { emitOpencode } from './emitters/opencode.mjs';
import { emitDsh } from './emitters/dsh.mjs';
import { emitChatgpt } from './emitters/chatgpt.mjs';
import { loadFirstPartyAssets, loadLocalMcpServers, scanExternalSources } from '../sources/loader.mjs';
import { detachLegacyExternalSkillLinks, projectSkillLinks } from '../sources/projector.mjs';
import { loadEffectiveConfig } from '../config/index.mjs';
import { filterByIncludeExclude, MODULE_DEFINITIONS, resolveModulesState } from '../modules/registry.mjs';

const EMITTERS = {
  antigravity: emitAntigravity,
  'claude-code': emitClaudeCode,
  codex: emitCodex,
  opencode: emitOpencode,
  dsh: emitDsh,
  chatgpt: emitChatgpt
};

const LOCAL_MCP_DIR = '.agents/local-mcp';
const LOCAL_MCP_INDEX = `${LOCAL_MCP_DIR}/servers.json`;
const LOCAL_MCP_OUTPUTS = {
  antigravity: ['adapters/antigravity/mcp_config.json', 'antigravity.mcp_config.json'],
  'claude-code': ['adapters/claude-code/.mcp.json', 'claude-code.mcp.json'],
  codex: ['adapters/codex/.codex/config.toml', 'codex.config.toml'],
  opencode: ['adapters/opencode/opencode.json', 'opencode.json'],
  dsh: ['adapters/dsh/cordis.patch.yml', 'dsh.cordis.patch.yml'],
  chatgpt: ['adapters/chatgpt/mcp.json', 'chatgpt.mcp.json']
};

function rejectSourceFindings(summary, diagnostics) {
  throw Object.assign(new Error(`${summary}: ${diagnostics.join(', ')}`), { summary, diagnostics });
}

export async function generateOutputsMap(projectRoot, firstPartyAssets, options = {}) {
  const root = path.resolve(projectRoot);
  const assets = firstPartyAssets ?? await loadFirstPartyAssets(root);
  const wsModules = resolveModulesState({ workspaceConfig: assets.workspaceConfig });
  const rootAgentsMd = await readTextLF(path.join(root, 'AGENTS.md'));
  const scanReport = await scanExternalSources(root);

  if (scanReport.collisions.length > 0) {
    rejectSourceFindings('Fail-closed collision detected in external assets',
      scanReport.collisions.map((c) => `${c.path} (${c.reason})`));
  }
  if (scanReport.securityFindings.length > 0) {
    rejectSourceFindings('Fail-closed security finding detected in external assets',
      scanReport.securityFindings.map((f) => `${f.ruleId}@${f.file}${f.line ? `:${f.line}` : ''}`));
  }
  if (scanReport.overrideIssues.length > 0) {
    rejectSourceFindings('Fail-closed override validation error',
      scanReport.overrideIssues.map((i) => `${i.path}: ${i.reason}`));
  }

  const context = {
    workspaceConfig: assets.workspaceConfig,
    skills: assets.skills,
    agents: assets.agents,
    mcpServers: assets.mcpServers,
    rootAgentsMd
  };

  const outputs = {};
  const enabledHarnesses = wsModules.harnesses.enabled === false
    ? []
    : (Array.isArray(wsModules.harnesses.harnesses)
      ? wsModules.harnesses.harnesses
      : (assets.workspaceConfig?.harnesses?.enabled || Object.keys(EMITTERS)));

  for (const harness of enabledHarnesses) {
    const emitter = EMITTERS[harness];
    if (!emitter) {
      throw new Error(`Unknown harness declared in workspace.json: ${harness}`);
    }
    const harnessFiles = emitter(context);
    for (const [relPath, content] of Object.entries(harnessFiles)) {
      const normalized = normalizeLF(content);
      const bytes = Buffer.byteLength(normalized, 'utf8');
      const cap = HARNESS_PROMPT_CAPS_BYTES[harness];
      if (relPath.endsWith('AGENTS.md') && cap && bytes > cap) {
        throw new Error(`AGENTS.md (${bytes} B) exceeds cap for ${harness} (${cap} B)`);
      }
      outputs[relPath] = normalized;
    }
  }

  // Generate 3 lean XML maps (workspace.xml, mcp-servers.xml, external-sources.xml)
  outputs['maps/workspace.xml'] = renderXmlDocument({
    tag: 'workspace-map',
    attrs: {
      schemaVersion: 'map/1',
      name: assets.workspaceConfig.name,
      version: assets.workspaceConfig.version
    },
    children: [
      {
        tag: 'entrypoints',
        children: [
          { tag: 'entrypoint', attrs: { id: 'cli', path: 'core/cli.mjs' } },
          { tag: 'entrypoint', attrs: { id: 'rules', path: 'AGENTS.md' } },
          { tag: 'entrypoint', attrs: { id: 'demo-catalog', path: 'demo-kb/catalog.json' } }
        ]
      },
      {
        tag: 'harnesses',
        children: enabledHarnesses.map((h) => ({
          tag: 'harness',
          attrs: { id: h, adapter: `adapters/${h}` }
        }))
      },
      {
        tag: 'modules',
        children: MODULE_DEFINITIONS.map((def) => {
          const mod = wsModules[def.id];
          return {
            tag: 'module',
            attrs: {
              id: def.id,
              enabled: String(Boolean(mod.enabled)),
              required: String(Boolean(mod.required))
            }
          };
        })
      },
      {
        tag: 'maps',
        children: [
          { tag: 'map', attrs: { id: 'mcp-servers', path: 'maps/mcp-servers.xml' } },
          { tag: 'map', attrs: { id: 'external-sources', path: 'maps/external-sources.xml' } }
        ]
      }
    ]
  });

  outputs['maps/mcp-servers.xml'] = renderXmlDocument({
    tag: 'mcp-servers-map',
    attrs: { schemaVersion: 'map/1', defaultEnabled: 'false' },
    children: assets.mcpServers.map((srv) => ({
      tag: 'server',
      attrs: {
        name: srv.name,
        origin: srv.origin || 'core',
        transport: srv.transport || 'stdio',
        defaultEnabled: String(Boolean(srv.default_enabled)),
        spec: srv.specRelPath || 'workspace.local.json'
      },
      children: (srv.tools || []).map((t) => ({
        tag: 'tool',
        attrs: { name: t }
      }))
    }))
  });

  outputs['maps/external-sources.xml'] = renderXmlDocument({
    tag: 'external-sources-map',
    attrs: { schemaVersion: 'map/1', mode: 'manual-pull-only' },
    children: scanReport.repos.map((repo) => ({
      tag: 'source',
      attrs: {
        name: repo.name,
        path: repo.path,
        gitHead: repo.gitHead || 'unknown',
        quarantined: String(repo.quarantined),
        skills: String(repo.skills.length),
        agents: String(repo.agents.length)
      }
    }))
  });

  // Tracked manifest (excludes symlinked directories per PORT-002)
  const manifestEntries = Object.keys(outputs)
    .filter((p) => p.startsWith('adapters/'))
    .sort()
    .map((p) => ({
      path: p,
      bytes: Buffer.byteLength(outputs[p], 'utf8')
    }));

  outputs['adapters/generated-manifest.json'] = `${JSON.stringify({
    schemaVersion: 'generated-manifest/2',
    excludedFromManifest: ['.agents/skills', 'adapters/*/skills (symlink mounts)'],
    files: manifestEntries
  }, null, 2)}\n`;

  // Generate gitignored personal MCP files separately — NEVER into tracked adapters/ or maps/
  const localMcpServers = await loadLocalMcpServers(root, options);
  const localOutputs = {};
  if (localMcpServers.length > 0) {
    localOutputs[LOCAL_MCP_INDEX] = `${JSON.stringify({
      schemaVersion: 'local-mcp/1',
      warning: 'Gitignored personal MCP config generated from workspace.local.json; never commit.',
      servers: localMcpServers
    }, null, 2)}\n`;

    const localCtx = {
      workspaceConfig: assets.workspaceConfig,
      skills: [],
      agents: [],
      mcpServers: localMcpServers,
      rootAgentsMd: ''
    };
    for (const harness of enabledHarnesses) {
      const mapping = LOCAL_MCP_OUTPUTS[harness];
      if (!mapping) continue;
      const emitted = EMITTERS[harness](localCtx);
      const [srcKey, destKey] = mapping;
      if (emitted[srcKey]) {
        localOutputs[`${LOCAL_MCP_DIR}/${destKey}`] = normalizeLF(emitted[srcKey]);
      }
    }
  }

  return { outputs, localOutputs, scanReport };
}

async function writeGeneratedFiles(root, outputs) {
  let written = 0;
  for (const [relPath, content] of Object.entries(outputs)) {
    const filePath = ensureWithinRoot(root, relPath);
    const changed = relPath.endsWith('.json')
      ? await writeJsonLF(filePath, JSON.parse(content), { ifChanged: true })
      : await writeTextLF(filePath, content, { ifChanged: true });
    if (changed) written++;
  }
  return written;
}

async function syncLocalMcpFiles(root, outputs) {
  const localDir = ensureWithinRoot(root, LOCAL_MCP_DIR);
  const managedPaths = [LOCAL_MCP_INDEX, ...Object.values(LOCAL_MCP_OUTPUTS).map(([, name]) => `${LOCAL_MCP_DIR}/${name}`)];
  const hadDirectory = await exists(localDir);
  if (hadDirectory && !(await fs.lstat(localDir)).isDirectory()) {
    throw new Error(`Expected directory at local MCP path: ${localDir}`);
  }
  const written = await writeGeneratedFiles(root, outputs);
  if (hadDirectory) {
    for (const relPath of managedPaths) {
      if (Object.hasOwn(outputs, relPath)) continue;
      const filePath = ensureWithinRoot(root, relPath);
      if (await exists(filePath)) await fs.unlink(filePath);
    }
    if ((await fs.readdir(localDir)).length === 0) await fs.rmdir(localDir);
  }
  return written;
}

export async function syncWorkspace(projectRoot, {
  check = false,
  copyLinks = false,
  globalConfigPath,
  homeDir
} = {}) {
  const root = path.resolve(projectRoot);
  const assets = await loadFirstPartyAssets(root);
  const trackedHarnesses = assets.workspaceConfig?.harnesses?.enabled ?? Object.keys(EMITTERS);

  if (check) {
    const { outputs, scanReport } = await generateOutputsMap(root, assets, { ignoreGlobal: true });
    const diffs = [];
    for (const [relPath, expected] of Object.entries(outputs)) {
      const absPath = path.join(root, relPath);
      if (!(await exists(absPath))) {
        diffs.push({ path: relPath, status: 'missing' });
        continue;
      }
      const actual = await readTextLF(absPath);
      if (actual !== expected) {
        diffs.push({ path: relPath, status: 'out-of-date' });
      }
    }
    return {
      ok: diffs.length === 0,
      checkedFiles: Object.keys(outputs).length,
      diffs,
      scanReport
    };
  }

  const effective = await loadEffectiveConfig(root, { globalConfigPath, homeDir });
  const runtimeHarnesses = effective.effectiveHarnesses.filter((h) => trackedHarnesses.includes(h));

  await detachLegacyExternalSkillLinks(root, trackedHarnesses);
  const { outputs, localOutputs, scanReport } = await generateOutputsMap(root, assets, { globalConfigPath, homeDir });

  const skillsModule = effective.modules.skills;
  const disableSkills = skillsModule.enabled === false;
  const coreSkillSlugs = disableSkills
    ? []
    : filterByIncludeExclude(assets.skills, (s) => s.slug, skillsModule).map((s) => s.slug);
  const repoExternal = effective.modules.repositories.enabled === false
    ? []
    : filterByIncludeExclude(scanReport.approvedExternalSkills, (s) => s.repo || '', effective.modules.repositories);
  const runtimeExternalSkills = disableSkills
    ? []
    : filterByIncludeExclude(repoExternal, (s) => s.slug, skillsModule);

  const links = await projectSkillLinks(root, {
    copy: copyLinks,
    externalSkills: runtimeExternalSkills,
    enabledHarnesses: runtimeHarnesses,
    coreSkillSlugs,
    disableSkills
  });

  const writtenFiles = await writeGeneratedFiles(root, outputs);
  let writtenLocalFiles = await syncLocalMcpFiles(root, effective.modules.mcp.enabled === false ? {} : localOutputs);

  const runtimeConfigPath = path.join(root, '.agents', 'runtime-config.json');
  if (effective.hasUserOverrides) {
    const changed = await writeJsonLF(runtimeConfigPath, {
      schemaVersion: 'runtime-config/1',
      warning: 'Gitignored effective runtime configuration; never commit.',
      globalConfigPath: effective.globalConfigPath,
      effectiveHarnesses: runtimeHarnesses,
      extraCatalogs: effective.extraCatalogs,
      localMcpServers: effective.localMcpServers.map((s) => s.name),
      modules: effective.modules
    }, { ifChanged: true });
    if (changed) writtenLocalFiles++;
  } else if (await exists(runtimeConfigPath)) {
    await fs.unlink(runtimeConfigPath);
  }

  return {
    ok: true,
    writtenFiles,
    writtenLocalFiles,
    changedMounts: links.filter((mount) => mount.changed).length,
    links,
    scanReport
  };
}
