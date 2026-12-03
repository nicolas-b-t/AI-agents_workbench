# Configuring ChatGPT Desktop (Universal Plugins)

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the ChatGPT Universal Plugins bundle under `adapters/chatgpt/`:
- `plugin.json` — Plugin manifest (`$schema` `agent-plugins.org` 1.0.0) setting `com.openai.requires_local_executor: true`.
- `.agents/plugins/marketplace.json` — Local marketplace descriptor referencing `../../plugin.json` with `requiresLocalExecutor: true`.
- `AGENTS.md` — Shared Prompt 0 rules.
- `mcp.json` — Local `stdio` MCP definitions (`disabled: true`, noting `"Requires ChatGPT Desktop local executor"`).
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `chatgpt` is in `harnesses.enabled`.

## Global Skill Installation

Preview, apply, or remove the global skill mount under `~/.agents/skills-agent-workspace-arch`:

```bash
node core/cli.mjs wire --harnesses chatgpt
node core/cli.mjs wire --apply --harnesses chatgpt
node core/cli.mjs wire --unwire --harnesses chatgpt
```

Note: If you use both Codex and ChatGPT on the same machine, Codex installs individual skills under `~/.agents/skills/<skill>/`, whereas ChatGPT `wire` places its mount at `~/.agents/skills-agent-workspace-arch`.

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
Note: `adapters/chatgpt/mcp.json` references `./mcp/<server>/server.mjs`, which resolves cleanly from the workspace root but fails if ChatGPT Desktop launches the plugin with `adapters/chatgpt/` as its working directory.
- **Workaround:** Ensure the ChatGPT Desktop local executor runs with the `agent-workspace-arch` workspace root as working directory, or configure local MCP commands to reference the workspace's `mcp/<server>/server.mjs` and `--project-root` directly.

## Capability Mappings

- **Models:** `fast` -> `mini`, `balanced` -> `default`, `reasoning` -> `reasoning`, `inherit` -> `default`

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Status: apply the MCP path workaround above if your client changes its working directory.

## Per-Machine Selection

- To enable or restrict `chatgpt` per machine without editing tracked `workspace.json`, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.agent-workspace-arch/config.json` or `workspace.local.json`, then run `node core/cli.mjs sync` ([`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).
- [Central Documentation Index](../../README.md)
