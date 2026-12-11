import os from 'node:os';
import path from 'node:path';
import { ensureWithinRoot, exists, readJson, writePrivateJsonLF } from '../lib/fs-utils.mjs';
import { resolveWorkspacePaths } from '../lib/workspace-paths.mjs';
import { TARGET_HARNESSES } from '../harnesses/registry.mjs';
import {
  getModuleDefinition,
  MODULE_DEFINITIONS,
  resolveModulesState
} from '../modules/registry.mjs';

export function resolveGlobalConfigPath({ globalConfigPath, homeDir } = {}) {
  if (typeof globalConfigPath === 'string' && globalConfigPath.trim().length > 0) {
    return path.resolve(globalConfigPath.trim());
  }
  const envPath = process.env.AIW_GLOBAL_CONFIG;
  if (typeof envPath === 'string' && envPath.trim().length > 0) {
    return path.resolve(envPath.trim());
  }
  return path.join(homeDir || os.homedir(), '.ai-agents_workbench', 'config.json');
}

async function readOptionalJson(filePath) {
  if (!(await exists(filePath))) return null;
  try {
    return await readJson(filePath);
  } catch (err) {
    throw new Error(`Invalid JSON in config file ${filePath}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

function cfgHasOverrides(cfg) {
  if (!cfg || typeof cfg !== 'object') return false;
  if (cfg.modules && typeof cfg.modules === 'object' && Object.keys(cfg.modules).length > 0) return true;
  if (Array.isArray(cfg.harnesses?.enabled)) return true;
  if (Array.isArray(cfg.kb?.extraCatalogs) && cfg.kb.extraCatalogs.length > 0) return true;
  if (Array.isArray(cfg.mcp?.servers) && cfg.mcp.servers.length > 0) return true;
  return false;
}

export function resolveConfigPath(projectRoot, { scope = 'global', globalConfigPath, homeDir } = {}) {
  if (scope !== 'global' && scope !== 'local') {
    throw new Error(`Invalid config scope "${scope}": expected "global" or "local"`);
  }
  if (scope === 'global') {
    return resolveGlobalConfigPath({ globalConfigPath, homeDir });
  }
  const { systemRoot, localConfig } = resolveWorkspacePaths(projectRoot);
  return ensureWithinRoot(systemRoot, localConfig);
}

export function resolveTrackedHarnesses(workspaceConfig = {}, trackedModules = resolveModulesState({ workspaceConfig })) {
  if (trackedModules.harnesses?.enabled === false) {
    return [];
  }
  if (Array.isArray(trackedModules.harnesses?.harnesses)) {
    return [...trackedModules.harnesses.harnesses];
  }
  if (Array.isArray(workspaceConfig?.harnesses?.enabled)) {
    return [...workspaceConfig.harnesses.enabled];
  }
  return [...TARGET_HARNESSES];
}

function resolveEffectiveHarnesses(workspaceConfig, globalConfig, localConfig, modules) {
  if (modules.harnesses?.enabled === false) {
    return [];
  }

  let selected = Array.isArray(workspaceConfig?.harnesses?.enabled)
    ? [...workspaceConfig.harnesses.enabled]
    : [...TARGET_HARNESSES];

  if (Array.isArray(workspaceConfig?.modules?.harnesses?.enabled)) {
    selected = [...workspaceConfig.modules.harnesses.enabled];
  }
  if (Array.isArray(globalConfig?.harnesses?.enabled)) {
    selected = [...globalConfig.harnesses.enabled];
  }
  if (Array.isArray(globalConfig?.modules?.harnesses?.enabled)) {
    selected = [...globalConfig.modules.harnesses.enabled];
  }
  if (Array.isArray(localConfig?.harnesses?.enabled)) {
    selected = [...localConfig.harnesses.enabled];
  }
  if (Array.isArray(localConfig?.modules?.harnesses?.enabled)) {
    selected = [...localConfig.modules.harnesses.enabled];
  }

  return [...new Set(selected.filter((h) => typeof h === 'string' && h.trim().length > 0))];
}

function mergeExtraCatalogs(workspaceConfig, globalConfig, localConfig) {
  const seen = new Set();
  const merged = [];
  for (const cfg of [workspaceConfig, globalConfig, localConfig]) {
    const list = Array.isArray(cfg?.kb?.extraCatalogs) ? cfg.kb.extraCatalogs : [];
    for (const item of list) {
      if (typeof item !== 'string' || item.trim().length === 0) continue;
      if (!seen.has(item)) {
        seen.add(item);
        merged.push(item);
      }
    }
  }
  return merged;
}

function normalizeLocalMcpServer(srv) {
  return {
    name: srv.name,
    description: srv.description || 'User-registered local MCP server',
    transport: srv.transport || 'stdio',
    default_enabled: srv.default_enabled ?? false,
    command: srv.command,
    args: Array.isArray(srv.args) ? srv.args : [],
    env: srv.env && typeof srv.env === 'object' ? srv.env : {},
    tools: Array.isArray(srv.tools) ? srv.tools : [],
    origin: 'user-local'
  };
}

function validatePersonalMcp(config) {
  if (config === null) return;
  if (!Array.isArray(config.servers)) throw new Error('Expected a servers array in mcp/servers.json');
  const names = new Set();
  for (const [index, server] of config.servers.entries()) {
    const location = `mcp/servers.json: servers[${index}]`;
    if (typeof server?.name !== 'string' || !server.name.trim() ||
        typeof server.command !== 'string' || !server.command.trim()) {
      throw new Error(`${location} requires a name and command`);
    }
    if (names.has(server.name)) throw new Error(`${location} repeats the server name "${server.name}"`);
    names.add(server.name);
    if (server.args !== undefined && (!Array.isArray(server.args) || !server.args.every((arg) => typeof arg === 'string'))) {
      throw new Error(`${location} requires an array of strings for args`);
    }
    if (server.env !== undefined && (!server.env || typeof server.env !== 'object' ||
        Array.isArray(server.env) || !Object.values(server.env).every((value) => typeof value === 'string'))) {
      throw new Error(`${location} requires an object with string values for env`);
    }
  }
}

function mergeLocalMcpServers(globalConfig, localConfig, personalConfig, mcpModuleState, installed) {
  if (mcpModuleState?.enabled === false) {
    return [];
  }
  const byName = new Map();
  for (const cfg of [globalConfig, localConfig, personalConfig]) {
    const servers = Array.isArray(cfg?.mcp?.servers) ? cfg.mcp.servers : [];
    for (const srv of servers) {
      if (!srv?.name || !srv?.command) continue;
      const server = normalizeLocalMcpServer(srv);
      if (installed) server.default_enabled = false;
      byName.set(srv.name, server);
    }
  }
  const serverToggles = mcpModuleState?.servers || {};
  return [...byName.values()].filter((srv) => serverToggles[srv.name] !== false);
}

export async function loadEffectiveConfig(projectRoot, {
  globalConfigPath,
  homeDir,
  ignoreGlobal = false
} = {}) {
  const layout = resolveWorkspacePaths(projectRoot);
  const { installed, workspaceRoot, systemRoot, localConfig: localPath } = layout;
  const resolvedGlobalPath = resolveGlobalConfigPath({ globalConfigPath, homeDir });
  const skipGlobal = Boolean(ignoreGlobal) || process.env.AIW_IGNORE_GLOBAL_CONFIG === '1';

  const workspaceConfig = (await readOptionalJson(path.join(systemRoot, 'workspace.json'))) || {};
  const globalConfig = skipGlobal ? null : await readOptionalJson(resolvedGlobalPath);
  const localConfig = await readOptionalJson(ensureWithinRoot(systemRoot, localPath));

  const trackedModules = resolveModulesState({ workspaceConfig });
  const trackedHarnesses = resolveTrackedHarnesses(workspaceConfig, trackedModules);
  const modules = resolveModulesState({
    workspaceConfig,
    globalConfig,
    localConfig
  });

  const effectiveHarnesses = resolveEffectiveHarnesses(workspaceConfig, globalConfig, localConfig, modules);
  const extraCatalogs = mergeExtraCatalogs(workspaceConfig, globalConfig, localConfig);
  const personalConfig = installed && modules.mcp.enabled !== false
    ? await readOptionalJson(ensureWithinRoot(workspaceRoot, 'mcp/servers.json'))
    : null;
  validatePersonalMcp(personalConfig);
  const localMcpServers = mergeLocalMcpServers(
    globalConfig, localConfig, { mcp: personalConfig }, modules.mcp, installed
  );
  const hasUserOverrides = cfgHasOverrides(globalConfig) || cfgHasOverrides(localConfig) || localMcpServers.length > 0;

  return {
    layout,
    workspaceConfig,
    globalConfig,
    localConfig,
    globalConfigPath: resolvedGlobalPath,
    hasUserOverrides,
    trackedModules,
    trackedHarnesses,
    modules,
    effectiveHarnesses,
    extraCatalogs,
    localMcpServers
  };
}

export function buildDefaultGlobalConfig() {
  const modules = {};
  for (const def of MODULE_DEFINITIONS) {
    modules[def.id] = { enabled: def.defaultEnabled };
  }
  return {
    $schema: './rules/org-policy/global-config.schema.json',
    schemaVersion: 'global-config/1',
    modules,
    harnesses: {},
    kb: {
      extraCatalogs: []
    },
    mcp: {
      servers: []
    }
  };
}

export function buildDefaultLocalConfig({ enabledHarnesses } = {}) {
  return {
    $schema: './rules/org-policy/global-config.schema.json',
    schemaVersion: 'global-config/1',
    modules: Array.isArray(enabledHarnesses) ? { harnesses: { enabled: enabledHarnesses } } : {},
    harnesses: {},
    kb: {
      extraCatalogs: []
    },
    mcp: {
      servers: []
    }
  };
}

export async function initConfigFile(projectRoot, {
  scope = 'global',
  globalConfigPath,
  homeDir,
  force = false
} = {}) {
  const targetPath = resolveConfigPath(projectRoot, { scope, globalConfigPath, homeDir });

  const alreadyExists = await exists(targetPath);
  if (alreadyExists && !force) {
    throw new Error(`Config file already exists at ${targetPath}; pass --force to overwrite`);
  }

  const payload = scope === 'global' ? buildDefaultGlobalConfig() : buildDefaultLocalConfig();
  await writePrivateJsonLF(targetPath, payload);
  return {
    created: true,
    overwritten: alreadyExists,
    scope,
    path: targetPath,
    config: payload
  };
}

export async function setModuleEnabled(projectRoot, moduleId, enabled, {
  scope = 'global',
  globalConfigPath,
  homeDir
} = {}) {
  const def = getModuleDefinition(moduleId);
  if (!def) {
    throw new Error(`Unknown module ID "${moduleId}"`);
  }
  if (def.required && enabled === false) {
    throw new Error(`Module "${moduleId}" is required and cannot be disabled`);
  }
  const configPath = resolveConfigPath(projectRoot, { scope, globalConfigPath, homeDir });

  const existing = await readOptionalJson(configPath);
  const cfg = existing && typeof existing === 'object'
    ? existing
    : (scope === 'global' ? buildDefaultGlobalConfig() : buildDefaultLocalConfig());

  if (!cfg.modules || typeof cfg.modules !== 'object' || Array.isArray(cfg.modules)) {
    cfg.modules = {};
  }
  const prevEntry = cfg.modules[moduleId] && typeof cfg.modules[moduleId] === 'object' && !Array.isArray(cfg.modules[moduleId])
    ? cfg.modules[moduleId]
    : {};
  cfg.modules[moduleId] = {
    ...prevEntry,
    enabled: Boolean(enabled)
  };

  await writePrivateJsonLF(configPath, cfg);
  const effective = await loadEffectiveConfig(projectRoot, { globalConfigPath, homeDir });

  return {
    moduleId,
    enabled: Boolean(enabled),
    scope,
    configPath,
    module: effective.modules[moduleId]
  };
}
