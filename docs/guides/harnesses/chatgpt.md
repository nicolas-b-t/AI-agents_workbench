# Configuring ChatGPT Desktop (Universal Plugins)

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the ChatGPT Universal Plugins bundle under `adapters/chatgpt/`:
- `plugin.json` — Plugin manifest (`$schema` `agent-plugins.org` 1.0.0) setting `com.openai.requires_local_executor: true`.
- `.agents/plugins/marketplace.json` — Local marketplace descriptor referencing `../../plugin.json` with `requiresLocalExecutor: true`.
- `AGENTS.md` — Shared Prompt 0 rules.
- `mcp.json` — Local `stdio` MCP definitions (`disabled: true`, noting `"Requires ChatGPT Desktop local executor"`).
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `chatgpt` is in `harnesses.enabled`.

## Global Skill Installation

Preview, apply, or remove the global skill mount under `~/.agents/skills-ai-agents_workbench`:

```bash
node core/cli.mjs wire --harnesses chatgpt
node core/cli.mjs wire --apply --harnesses chatgpt
node core/cli.mjs wire --unwire --harnesses chatgpt
```

Note: If you use both Codex and ChatGPT on one machine, each tool installs skills in a different place. Codex installs each skill under `~/.agents/skills/<skill>/`. ChatGPT `wire` puts its mount at `~/.agents/skills-ai-agents_workbench`.

## Configuring MCP Servers

`adapters/chatgpt/mcp.json` defines the three core `stdio` MCP servers disabled by default:

```json
{
  "mcpServers": {
    "repertory": {
      "type": "stdio",
      "command": "node",
      "args": ["./mcp/repertory/server.mjs", "--project-root", "."],
      "disabled": true,
      "note": "Requires ChatGPT Desktop local executor"
    }
  }
}
```

### Known Packaging Gap and Workaround
Note: `adapters/chatgpt/mcp.json` refers to `./mcp/<server>/server.mjs`. This path works from the workspace root. It fails when ChatGPT Desktop starts the plugin with `adapters/chatgpt/` as the working directory.
- **Workaround:** Start the ChatGPT Desktop local executor with the `ai-agents_workbench` workspace root as the working directory. As an alternative, point the local MCP commands to the workspace `mcp/<server>/server.mjs` and `--project-root` directly.

## Capability Mappings

- **Models:** `fast` -> `mini`, `balanced` -> `default`, `reasoning` -> `reasoning`, `inherit` -> `default`

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Status: apply the MCP path workaround above if your client changes its working directory.

## Per-Machine Selection

- To enable or limit `chatgpt` on one machine, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.ai-agents_workbench/config.json` or `workspace.local.json`. Then run `node core/cli.mjs sync`. Tracked `workspace.json` does not change. See [`../modular-architecture-and-config.md`](../modular-architecture-and-config.md).
- [Central Documentation Index](../../README.md)
