import { mapModelTier, mapTools } from '../capabilities.mjs';
import { serializeFrontmatter } from '../../lib/frontmatter.mjs';

export function emitClaudeCode({ workspaceConfig, agents, mcpServers, rootAgentsMd }) {
  const files = {};

  const agentFileRefs = agents.map((a) => `./agents/${a.slug}.md`);

  // Must use explicit file paths array for agents (never directory paths)
  files['adapters/claude-code/.claude-plugin/plugin.json'] = `${JSON.stringify({
    name: workspaceConfig.name,
    version: workspaceConfig.version,
    description: 'Portable AI-agents_workbench plugin for Claude Code',
    agents: agentFileRefs
  }, null, 2)}\n`;

  files['adapters/claude-code/AGENTS.md'] = rootAgentsMd;
  files['adapters/claude-code/CLAUDE.md'] = '@AGENTS.md\n';

  for (const agent of agents) {
    const mappedTools = mapTools('claude-code', agent.tools);
    const disallowedTools = agent.readOnly ? ['Edit', 'Write', 'Bash'] : [];
    const meta = {
      name: agent.name,
      description: agent.description,
      model: mapModelTier('claude-code', agent.modelTier),
      tools: mappedTools
    };
    if (disallowedTools.length > 0) {
      meta.disallowedTools = disallowedTools;
    }
    files[`adapters/claude-code/agents/${agent.slug}.md`] = serializeFrontmatter(meta, agent.body);
  }

  const mcpServersMap = Object.create(null);
  for (const srv of mcpServers) {
    mcpServersMap[srv.name] = {
      type: 'stdio',
      command: srv.command,
      args: (srv.args || []).map((a) => a.replace(/\$\{PROJECT_ROOT\}/g, '${CLAUDE_PLUGIN_ROOT}/../..')),
      ...(Object.keys(srv.env || {}).length ? { env: srv.env } : {}),
      disabled: true
    };
  }
  files['adapters/claude-code/.mcp.json'] = `${JSON.stringify({ mcpServers: mcpServersMap }, null, 2)}\n`;

  return files;
}
