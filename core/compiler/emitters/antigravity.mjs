import { mapModelTier, mapTools } from '../capabilities.mjs';
import { serializeFrontmatter } from '../../lib/frontmatter.mjs';

function mapPolicy(policy) {
  if (policy === 'never' || policy === 'ask') return 'sandbox';
  if (['sandbox', 'auto', 'eager', 'off'].includes(policy)) return policy;
  return 'sandbox';
}

export function emitAntigravity({ workspaceConfig, agents, mcpServers, rootAgentsMd }) {
  const files = {};

  // Strict additionalProperties: false — NO components or _generated keys
  files['adapters/antigravity/.antigravity-plugin/plugin.json'] = `${JSON.stringify({
    name: workspaceConfig.name,
    version: workspaceConfig.version,
    description: 'Portable AI-agents_workbench plugin for Antigravity',
    author: { name: 'ai-agents_workbench' },
    license: 'Apache-2.0'
  }, null, 2)}\n`;

  files['adapters/antigravity/rules/AGENTS.md'] = rootAgentsMd;

  for (const agent of agents) {
    const policy = mapPolicy(agent.readOnly ? 'sandbox' : agent.executionPolicy);
    const meta = {
      name: agent.name,
      description: agent.description,
      model: mapModelTier('antigravity', agent.modelTier),
      commandExecutionPolicy: policy,
      tools: mapTools('antigravity', agent.tools)
    };
    files[`adapters/antigravity/agents/${agent.slug}.md`] = serializeFrontmatter(meta, agent.body);
  }

  const mcpEntries = Object.create(null);
  for (const srv of mcpServers) {
    mcpEntries[srv.name] = {
      command: srv.command,
      args: (srv.args || []).map((a) => a.replace(/\$\{PROJECT_ROOT\}/g, '${PLUGIN_ROOT}/../..')),
      ...(Object.keys(srv.env || {}).length ? { env: srv.env } : {}),
      default_enabled: false
    };
  }
  files['adapters/antigravity/mcp_config.json'] = `${JSON.stringify({ mcpServers: mcpEntries }, null, 2)}\n`;

  return files;
}
