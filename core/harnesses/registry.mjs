import os from 'node:os';
import path from 'node:path';

/**
 * Canonical registry for all supported AI coding agent harnesses.
 * Centralizes detection hints, wire targets, compiler capabilities,
 * prompt byte caps, local MCP output paths, and skill-link flags.
 */
export const HARNESS_DEFINITIONS = Object.freeze([
  Object.freeze({
    id: 'antigravity',
    name: 'Antigravity',
    commands: Object.freeze(['agy', 'antigravity']),
    detectConfigDirs: Object.freeze(['.gemini/config', '.gemini/antigravity']),
    wireConfigDir: '.gemini/antigravity',
    manualHint: 'Install Antigravity and add its command to PATH.',
    promptCapBytes: 24000,
    models: Object.freeze({ fast: 'flash', balanced: 'pro', reasoning: 'pro', inherit: 'inherit' }),
    tools: Object.freeze({
      read: 'read_file',
      grep: 'grep_search',
      glob: 'find_by_name',
      edit: 'edit_file',
      write: 'write_file',
      bash: 'run_command',
      web: 'search_web',
      mcp: 'call_mcp_tool'
    }),
    executionPolicy: Object.freeze({
      sandbox: 'sandbox',
      auto: 'auto',
      eager: 'eager',
      off: 'off'
    }),
    localMcpOutput: Object.freeze(['adapters/antigravity/mcp_config.json', 'antigravity.mcp_config.json']),
    projectSkillLinks: true
  }),
  Object.freeze({
    id: 'claude-code',
    name: 'Claude Code',
    commands: Object.freeze(['claude']),
    detectConfigDirs: Object.freeze(['.claude']),
    wireConfigDir: '.claude',
    manualHint: 'Install Claude Code and add its command to PATH.',
    promptCapBytes: 32768,
    models: Object.freeze({ fast: 'haiku', balanced: 'sonnet', reasoning: 'opus', inherit: 'inherit' }),
    tools: Object.freeze({
      read: 'Read',
      grep: 'Grep',
      glob: 'Glob',
      edit: 'Edit',
      write: 'Write',
      bash: 'Bash',
      web: 'WebSearch',
      mcp: 'MCP'
    }),
    localMcpOutput: Object.freeze(['adapters/claude-code/.mcp.json', 'claude-code.mcp.json']),
    projectSkillLinks: true
  }),
  Object.freeze({
    id: 'codex',
    name: 'Codex',
    commands: Object.freeze(['codex']),
    detectConfigDirs: Object.freeze(['.codex']),
    wireConfigDir: '.codex',
    manualHint: 'Install the Codex CLI and add its command to PATH.',
    promptCapBytes: 32768,
    models: Object.freeze({ fast: 'low', balanced: 'medium', reasoning: 'high', inherit: 'medium' }),
    localMcpOutput: Object.freeze(['adapters/codex/.codex/config.toml', 'codex.config.toml']),
    projectSkillLinks: true
  }),
  Object.freeze({
    id: 'opencode',
    name: 'OpenCode',
    commands: Object.freeze(['opencode']),
    detectConfigDirs: Object.freeze(['.config/opencode']),
    wireConfigDir: '.config/opencode',
    manualHint: 'Install OpenCode and add its command to PATH.',
    promptCapBytes: 32768,
    models: Object.freeze({ fast: 'fast', balanced: 'balanced', reasoning: 'reasoning', inherit: 'inherit' }),
    tools: Object.freeze({
      read: 'read',
      grep: 'grep',
      glob: 'glob',
      edit: 'edit',
      write: 'write',
      bash: 'bash',
      web: 'webfetch',
      mcp: 'mcp'
    }),
    localMcpOutput: Object.freeze(['adapters/opencode/opencode.json', 'opencode.json']),
    projectSkillLinks: true
  }),
  Object.freeze({
    id: 'dsh',
    name: 'DeepSeek Harness',
    commands: Object.freeze(['dsh']),
    detectConfigDirs: Object.freeze(['.dsh']),
    wireConfigDir: '.dsh',
    manualHint: 'Install DeepSeek Harness and add its command to PATH.',
    promptCapBytes: 65536,
    models: Object.freeze({ fast: 'deepseek-chat', balanced: 'deepseek-chat', reasoning: 'deepseek-reasoner', inherit: 'deepseek-chat' }),
    localMcpOutput: Object.freeze(['adapters/dsh/cordis.patch.yml', 'dsh.cordis.patch.yml']),
    projectSkillLinks: false
  }),
  Object.freeze({
    id: 'chatgpt',
    name: 'ChatGPT',
    commands: Object.freeze([]),
    detectConfigDirs: Object.freeze(['.agents']),
    wireConfigDir: '.agents',
    manualHint: 'ChatGPT Desktop has no CLI; configure it with the adapter files after install.',
    promptCapBytes: 32768,
    models: Object.freeze({ fast: 'mini', balanced: 'default', reasoning: 'reasoning', inherit: 'default' }),
    localMcpOutput: Object.freeze(['adapters/chatgpt/mcp.json', 'chatgpt.mcp.json']),
    projectSkillLinks: true
  })
]);

const HARNESS_MAP = new Map(HARNESS_DEFINITIONS.map((def) => [def.id, def]));

export const TARGET_HARNESSES = Object.freeze(HARNESS_DEFINITIONS.map((def) => def.id));

export const SYMLINK_HARNESSES = Object.freeze(
  HARNESS_DEFINITIONS.filter((def) => def.projectSkillLinks).map((def) => def.id)
);

export const MODEL_MAP = Object.freeze(
  Object.fromEntries(HARNESS_DEFINITIONS.map((def) => [def.id, def.models]))
);

export const EXECUTION_POLICY_MAP = Object.freeze(
  Object.fromEntries(
    HARNESS_DEFINITIONS
      .filter((def) => def.executionPolicy)
      .map((def) => [def.id, def.executionPolicy])
  )
);

export const TOOL_MAP = Object.freeze(
  Object.fromEntries(
    HARNESS_DEFINITIONS
      .filter((def) => def.tools)
      .map((def) => [def.id, def.tools])
  )
);

export const HARNESS_PROMPT_CAPS_BYTES = Object.freeze(
  Object.fromEntries(HARNESS_DEFINITIONS.map((def) => [def.id, def.promptCapBytes]))
);

export const LOCAL_MCP_OUTPUTS = Object.freeze(
  Object.fromEntries(HARNESS_DEFINITIONS.map((def) => [def.id, def.localMcpOutput]))
);

/** Return the immutable definition for a harness ID, or null if unknown. */
export function getHarnessDefinition(id) {
  return HARNESS_MAP.get(id) ?? null;
}

/** Return the manual installation instruction for a harness ID. */
export function manualHarnessHint(id) {
  return HARNESS_MAP.get(id)?.manualHint ?? `Install ${id} and add it to PATH.`;
}

/** Resolve user-home destination directories used by `wire` for each harness. */
export function resolveHarnessWireDirs(homeDir = os.homedir()) {
  const dirs = {};
  for (const def of HARNESS_DEFINITIONS) {
    dirs[def.id] = path.join(homeDir, ...def.wireConfigDir.split('/'));
  }
  return dirs;
}

/** Map an abstract model tier to a harness-specific model identifier. */
export function mapModelTier(harness, tier = 'balanced') {
  const map = MODEL_MAP[harness] || {};
  return map[tier] || map.balanced || tier;
}

/** Map abstract tool identifiers to harness-specific tool names. */
export function mapTools(harness, abstractTools = []) {
  const map = TOOL_MAP[harness];
  if (!map) return abstractTools;
  return abstractTools.map((t) => map[t] || t);
}
