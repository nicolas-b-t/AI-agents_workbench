import fs from 'node:fs/promises';
import path from 'node:path';
import { ensureWithinRoot, exists, normalizeLF, readTextLF, toPosix, writeJsonLF, writePrivateJsonLF, writeTextLF } from '../lib/fs-utils.mjs';
import { renderXmlDocument } from '../lib/xml-map.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { HARNESS_PROMPT_CAPS_BYTES } from './capabilities.mjs';
import { emitAntigravity } from './emitters/antigravity.mjs';
import { emitClaudeCode } from './emitters/claude-code.mjs';
import { emitCodex } from './emitters/codex.mjs';
import { emitOpencode } from './emitters/opencode.mjs';
import { emitDsh } from './emitters/dsh.mjs';
import { emitChatgpt } from './emitters/chatgpt.mjs';
import { loadFirstPartyAssets, loadPersonalSkills, scanExternalSources } from '../sources/loader.mjs';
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

function validateSources(scanReport) {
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
}

async function generateSystemOutputs(systemRoot, assets) {
  const wsModules = resolveModulesState({ workspaceConfig: assets.workspaceConfig });
  const rootAgentsMd = await readTextLF(path.join(systemRoot, 'AGENTS.md'));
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
    attrs: { schemaVersion: 'map/1', mode: 'manual-pull-only' }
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

  return { outputs, enabledHarnesses };
}

function generateLocalMcpOutputs(layout, assets, effective, enabledHarnesses) {
  if (effective.modules.mcp.enabled === false) return {};
  const personal = effective.localMcpServers;
  if (layout.installed) {
    const builtInNames = new Set(assets.mcpServers.map((server) => server.name));
    for (const server of personal) {
      if (builtInNames.has(server.name)) throw new Error(`Personal MCP name "${server.name}" is reserved for a built-in server`);
    }
  }
  const localMcpServers = layout.installed
    ? [
        ...assets.mcpServers
          .filter((server) => effective.modules.mcp.servers[server.name] !== false)
          .map((server) => ({
            ...server,
            default_enabled: false,
            args: server.args.map((arg) => arg === '${PROJECT_ROOT}'
              ? toPosix(layout.workspaceRoot)
              : arg.startsWith('./mcp/') ? toPosix(path.join(layout.systemRoot, arg)) : arg)
          })),
        ...personal
      ]
    : personal;
  if (!localMcpServers.length) return {};
  const localDir = `${layout.runtimeDir}/local-mcp`;
  const localOutputs = {};
  localOutputs[`${localDir}/servers.json`] = `${JSON.stringify({
    schemaVersion: 'local-mcp/1',
    warning: 'Machine-specific MCP configuration. Keep this file private.',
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
    const [srcKey, destKey] = LOCAL_MCP_OUTPUTS[harness];
    const emitted = EMITTERS[harness](localCtx);
    localOutputs[`${localDir}/${destKey}`] = normalizeLF(emitted[srcKey]);
  }
  return localOutputs;
}

export async function generateOutputsMap(projectRoot, firstPartyAssets, options = {}) {
  const layout = resolveWorkspacePaths(projectRoot);
  const assets = firstPartyAssets ?? await loadFirstPartyAssets(projectRoot);
  const { outputs, enabledHarnesses } = await generateSystemOutputs(layout.systemRoot, assets);
  const effective = await loadEffectiveConfig(projectRoot, options);
  const scanReport = await scanExternalSources(projectRoot, { ...options, respectModules: true });
  validateSources(scanReport);
  const localOutputs = generateLocalMcpOutputs(layout, assets, effective, enabledHarnesses);
  return { outputs, localOutputs, scanReport };
}

async function writeGeneratedFiles(root, outputs, { privateFiles = false } = {}) {
  let written = 0;
  const writeJson = privateFiles ? writePrivateJsonLF : writeJsonLF;
  for (const [relPath, content] of Object.entries(outputs)) {
    const filePath = ensureWithinRoot(root, relPath);
    const json = relPath.endsWith('.json');
    const changed = json
      ? await writeJson(filePath, JSON.parse(content), { ifChanged: true })
      : await writeTextLF(filePath, content, { ifChanged: true });
    if (privateFiles && !json && process.platform !== 'win32') await fs.chmod(filePath, 0o600);
    if (changed) written++;
  }
  return written;
}

async function syncLocalMcpFiles(root, runtimeDir, outputs) {
  const prefix = `${runtimeDir}/local-mcp`;
  const localDir = ensureWithinRoot(root, prefix);
  const managedPaths = ['servers.json', ...Object.values(LOCAL_MCP_OUTPUTS).map(([, name]) => name)]
    .map((name) => `${prefix}/${name}`);
  const hadDirectory = await exists(localDir);
  if (hadDirectory && !(await fs.lstat(localDir)).isDirectory()) {
    throw new Error(`Expected directory at local MCP path: ${localDir}`);
  }
  const written = await writeGeneratedFiles(root, outputs, { privateFiles: true });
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
  homeDir,
  ignoreGlobal = false
} = {}) {
  const layout = resolveWorkspacePaths(projectRoot);
  const { workspaceRoot: root, systemRoot, runtimeDir, installed } = layout;
  const assets = await loadFirstPartyAssets(root);
  const { outputs, enabledHarnesses } = await generateSystemOutputs(systemRoot, assets);

  if (check) {
    const diffs = [];
    for (const [relPath, expected] of Object.entries(outputs)) {
      const absPath = ensureWithinRoot(systemRoot, relPath);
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
      diffs
    };
  }

  const configOptions = { globalConfigPath, homeDir, ignoreGlobal };
  const effective = await loadEffectiveConfig(root, configOptions);
  const runtimeHarnesses = effective.effectiveHarnesses.filter((h) => enabledHarnesses.includes(h));
  if (!installed) await detachLegacyExternalSkillLinks(root, enabledHarnesses);
  const scanReport = await scanExternalSources(root, { ...configOptions, respectModules: true });
  validateSources(scanReport);
  const localOutputs = generateLocalMcpOutputs(layout, assets, effective, installed ? runtimeHarnesses : enabledHarnesses);

  const skillsModule = effective.modules.skills;
  const disableSkills = skillsModule.enabled === false;
  const coreSkillSlugs = disableSkills
    ? []
    : filterByIncludeExclude(assets.skills, (s) => s.slug, skillsModule).map((s) => s.slug);
  const userSkills = disableSkills
    ? []
    : filterByIncludeExclude([
        ...scanReport.approvedExternalSkills,
        ...await loadPersonalSkills(root)
      ], (s) => s.slug, skillsModule);
  const usedSlugs = new Set(assets.skills.map((skill) => skill.slug.toLowerCase()));
  for (const skill of userSkills) {
    const key = skill.slug.toLowerCase();
    if (usedSlugs.has(key)) {
      const file = toPosix(path.relative(root, skill.filePath));
      rejectSourceFindings('Fail-closed skill collision', [`${file}: skill slug "${skill.slug}" is already in use`]);
    }
    usedSlugs.add(key);
  }

  const links = await projectSkillLinks(root, {
    copy: copyLinks,
    externalSkills: userSkills,
    enabledHarnesses: runtimeHarnesses,
    coreSkillSlugs,
    disableSkills
  });

  const writtenFiles = await writeGeneratedFiles(systemRoot, outputs);
  let writtenLocalFiles = await syncLocalMcpFiles(root, runtimeDir, localOutputs);

  const runtimeConfigPath = ensureWithinRoot(root, `${runtimeDir}/runtime-config.json`);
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
