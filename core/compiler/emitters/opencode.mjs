import { mapModelTier } from '../capabilities.mjs';
import { serializeFrontmatter } from '../../lib/frontmatter.mjs';

export function emitOpencode({ agents, mcpServers, rootAgentsMd }) {
  const files = {};

  files['adapters/opencode/AGENTS.md'] = rootAgentsMd;

  const servers = Object.create(null);
  for (const srv of mcpServers) {
    const commandArr = [
      srv.command,
      ...(srv.args || []).map((a) => a.replace(/\$\{PROJECT_ROOT\}/g, '.'))
    ];
    servers[srv.name] = {
      type: 'local',
      command: commandArr,
      disabled: true,
      environment: {
        AIW_PROJECT_ROOT: '{env:AIW_PROJECT_ROOT}',
        ...srv.env
      }
    };
  }

  files['adapters/opencode/opencode.json'] = `${JSON.stringify({
    $schema: 'https://opencode.ai/config.json',
    instructions: ['AGENTS.md'],
    mcp: {
      servers
    }
  }, null, 2)}\n`;

  for (const agent of agents) {
    const permissions = agent.readOnly
      ? { edit: 'deny', bash: 'deny' }
      : { edit: 'ask', bash: 'ask' };
    const meta = {
      name: agent.name,
      description: agent.description,
      model: mapModelTier('opencode', agent.modelTier),
      permissions
    };
    files[`adapters/opencode/.opencode/agents/${agent.slug}.md`] = serializeFrontmatter(meta, agent.body);
  }

  return files;
}
