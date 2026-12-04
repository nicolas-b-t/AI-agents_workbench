export function emitChatgpt({ workspaceConfig, mcpServers, rootAgentsMd }) {
  const files = {};

  // ChatGPT universal plugin schema: NO "agents" or "skills" arrays in plugin.json
  files['adapters/chatgpt/plugin.json'] = `${JSON.stringify({
    $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
    name: workspaceConfig.name,
    version: workspaceConfig.version,
    description: 'Portable workspace bundle for ChatGPT Universal Plugins (Desktop local executor for stdio MCPs)',
    extensions: {
      'com.openai': {
        requires_local_executor: true
      }
    }
  }, null, 2)}\n`;

  files['adapters/chatgpt/AGENTS.md'] = rootAgentsMd;

  const mcpEntries = Object.create(null);
  for (const srv of mcpServers) {
    mcpEntries[srv.name] = {
      type: 'stdio',
      command: srv.command,
      args: (srv.args || []).map((a) => a.replace(/\$\{PROJECT_ROOT\}/g, '.')),
      ...(Object.keys(srv.env || {}).length ? { env: srv.env } : {}),
      disabled: true,
      note: 'Requires ChatGPT Desktop local executor'
    };
  }
  files['adapters/chatgpt/mcp.json'] = `${JSON.stringify({ mcpServers: mcpEntries }, null, 2)}\n`;

  files['adapters/chatgpt/.agents/plugins/marketplace.json'] = `${JSON.stringify({
    schemaVersion: 'marketplace/1',
    plugins: [
      {
        name: workspaceConfig.name,
        version: workspaceConfig.version,
        manifest: '../../plugin.json',
        requiresLocalExecutor: true
      }
    ]
  }, null, 2)}\n`;

  return files;
}
