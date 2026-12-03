export const TARGET_HARNESSES = [
  'antigravity',
  'claude-code',
  'codex',
  'opencode',
  'dsh',
  'chatgpt'
];

export const MODEL_MAP = {
  antigravity: { fast: 'flash', balanced: 'pro', reasoning: 'pro', inherit: 'inherit' },
  'claude-code': { fast: 'haiku', balanced: 'sonnet', reasoning: 'opus', inherit: 'inherit' },
  opencode: { fast: 'fast', balanced: 'balanced', reasoning: 'reasoning', inherit: 'inherit' },
  codex: { fast: 'low', balanced: 'medium', reasoning: 'high', inherit: 'medium' },
  dsh: { fast: 'deepseek-chat', balanced: 'deepseek-chat', reasoning: 'deepseek-reasoner', inherit: 'deepseek-chat' },
  chatgpt: { fast: 'mini', balanced: 'default', reasoning: 'reasoning', inherit: 'default' }
};

export const EXECUTION_POLICY_MAP = {
  antigravity: {
    sandbox: 'sandbox',
    auto: 'auto',
    eager: 'eager',
    off: 'off'
  }
};

export const TOOL_MAP = {
  antigravity: {
    read: 'read_file',
    grep: 'grep_search',
    glob: 'find_by_name',
    edit: 'edit_file',
    write: 'write_file',
    bash: 'run_command',
    web: 'search_web',
    mcp: 'call_mcp_tool'
  },
  'claude-code': {
    read: 'Read',
    grep: 'Grep',
    glob: 'Glob',
    edit: 'Edit',
    write: 'Write',
    bash: 'Bash',
    web: 'WebSearch',
    mcp: 'MCP'
  },
  opencode: {
    read: 'read',
    grep: 'grep',
    glob: 'glob',
    edit: 'edit',
    write: 'write',
    bash: 'bash',
    web: 'webfetch',
    mcp: 'mcp'
  }
};

export const HARNESS_PROMPT_CAPS_BYTES = {
  antigravity: 24000,
  'claude-code': 32768,
  codex: 32768,
  opencode: 32768,
  dsh: 65536,
  chatgpt: 32768
};

export function mapModelTier(harness, tier = 'balanced') {
  const map = MODEL_MAP[harness] || {};
  return map[tier] || map.balanced || tier;
}

export function mapTools(harness, abstractTools = []) {
  const map = TOOL_MAP[harness];
  if (!map) return abstractTools;
  return abstractTools.map((t) => map[t] || t);
}
