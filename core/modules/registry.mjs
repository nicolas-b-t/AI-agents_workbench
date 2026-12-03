export const MODULE_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'core-governance',
    required: true,
    defaultEnabled: true,
    paths: Object.freeze(['AGENTS.md', 'CLAUDE.md', 'rules']),
    dependencies: Object.freeze([])
  }),
  Object.freeze({
    id: 'skills',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['skills']),
    dependencies: Object.freeze(['core-governance'])
  }),
  Object.freeze({
    id: 'agents',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['agents']),
    dependencies: Object.freeze(['core-governance'])
  }),
  Object.freeze({
    id: 'mcp',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['mcp']),
    dependencies: Object.freeze(['core-governance']),
    defaultServers: Object.freeze({
      repertory: true,
      'sec-scanner': true,
      'workspace-ops': true
    })
  }),
  Object.freeze({
    id: 'kb',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['demo-kb', 'my-knowledge']),
    dependencies: Object.freeze(['core-governance']),
    defaultDemoCatalog: true,
    defaultUserCatalog: true
  }),
  Object.freeze({
    id: 'repositories',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['sources', 'overrides']),
    dependencies: Object.freeze(['core-governance'])
  }),
  Object.freeze({
    id: 'harnesses',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['adapters']),
    dependencies: Object.freeze(['core-governance'])
  }),
  Object.freeze({
    id: 'auditing',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['core/audit', 'auditoria']),
    dependencies: Object.freeze(['core-governance'])
  }),
  Object.freeze({
    id: 'scaffolding',
    required: false,
    defaultEnabled: true,
    paths: Object.freeze(['core/scaffold']),
    dependencies: Object.freeze(['core-governance'])
  })
]);

export const MODULE_IDS = Object.freeze(MODULE_DEFINITIONS.map((m) => m.id));

const MODULE_MAP = new Map(MODULE_DEFINITIONS.map((m) => [m.id, m]));

export function getModuleDefinition(id) {
  return MODULE_MAP.get(id) ?? null;
}

function assertValidModuleIds(modulesObj, layerName) {
  if (!modulesObj || typeof modulesObj !== 'object' || Array.isArray(modulesObj)) {
    return;
  }
  for (const id of Object.keys(modulesObj)) {
    if (!MODULE_MAP.has(id)) {
      throw new Error(`Unknown module ID "${id}" in ${layerName} configuration`);
    }
  }
}

function createInitialModuleState(def) {
  const base = {
    id: def.id,
    enabled: def.defaultEnabled,
    required: def.required,
    defaultEnabled: def.defaultEnabled,
    paths: [...def.paths],
    dependencies: [...def.dependencies],
    source: 'default'
  };
  if (def.id === 'mcp') {
    base.servers = { ...def.defaultServers };
  } else if (def.id === 'kb') {
    base.demoCatalog = def.defaultDemoCatalog;
    base.userCatalog = def.defaultUserCatalog;
  }
  return base;
}

function applyModuleLayer(state, def, layerCfg, layerName) {
  if (layerCfg === undefined || layerCfg === null) return;
  if (typeof layerCfg !== 'object' || Array.isArray(layerCfg)) {
    throw new Error(`Invalid module configuration for "${def.id}" in ${layerName}: expected object`);
  }

  if (def.required && layerCfg.enabled === false) {
    throw new Error(`Module "${def.id}" is required and cannot be disabled (${layerName})`);
  }

  state.source = layerName;

  if (def.id === 'harnesses' && Array.isArray(layerCfg.enabled)) {
    state.enabled = layerCfg.enabled.length > 0;
    state.harnesses = [...layerCfg.enabled];
  } else if (typeof layerCfg.enabled === 'boolean') {
    state.enabled = def.required ? true : layerCfg.enabled;
    if (def.id === 'harnesses' && layerCfg.enabled === false) {
      state.harnesses = [];
    } else if (def.id === 'harnesses' && layerCfg.enabled === true) {
      delete state.harnesses;
    }
  }

  if (def.id === 'skills' || def.id === 'agents' || def.id === 'repositories') {
    if (Array.isArray(layerCfg.include)) {
      state.include = [...layerCfg.include];
    }
    if (Array.isArray(layerCfg.exclude)) {
      state.exclude = [...layerCfg.exclude];
    }
  }

  if (def.id === 'mcp' && layerCfg.servers && typeof layerCfg.servers === 'object' && !Array.isArray(layerCfg.servers)) {
    const mergedServers = { ...(state.servers || {}) };
    for (const [srvName, srvEnabled] of Object.entries(layerCfg.servers)) {
      if (typeof srvEnabled === 'boolean') {
        mergedServers[srvName] = srvEnabled;
      }
    }
    state.servers = mergedServers;
  }

  if (def.id === 'kb') {
    if (typeof layerCfg.demoCatalog === 'boolean') {
      state.demoCatalog = layerCfg.demoCatalog;
    }
    if (typeof layerCfg.userCatalog === 'boolean') {
      state.userCatalog = layerCfg.userCatalog;
    }
  }
}

export function resolveModulesState({
  workspaceConfig = null,
  globalConfig = null,
  localConfig = null
} = {}) {
  assertValidModuleIds(workspaceConfig?.modules, 'workspace');
  assertValidModuleIds(globalConfig?.modules, 'global');
  assertValidModuleIds(localConfig?.modules, 'local');

  const resolved = {};
  for (const def of MODULE_DEFINITIONS) {
    const state = createInitialModuleState(def);
    applyModuleLayer(state, def, workspaceConfig?.modules?.[def.id], 'workspace');
    applyModuleLayer(state, def, globalConfig?.modules?.[def.id], 'global');
    applyModuleLayer(state, def, localConfig?.modules?.[def.id], 'local');
    resolved[def.id] = state;
  }
  return resolved;
}

export function filterByIncludeExclude(items, keyFn, cfg) {
  if (!Array.isArray(items)) return [];
  if (!cfg) return [...items];
  if (cfg.enabled === false) return [];

  const keysOf = (item) => {
    const raw = keyFn(item);
    return Array.isArray(raw) ? raw : [raw];
  };

  let result = [...items];
  if (Array.isArray(cfg.include)) {
    const inc = new Set(cfg.include);
    result = result.filter((item) => keysOf(item).some((k) => inc.has(k)));
  }
  if (Array.isArray(cfg.exclude) && cfg.exclude.length > 0) {
    const exc = new Set(cfg.exclude);
    result = result.filter((item) => !keysOf(item).some((k) => exc.has(k)));
  }
  return result;
}
