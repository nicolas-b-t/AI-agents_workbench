# Configuring Claude Code

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the Claude Code plugin bundle under `adapters/claude-code/`:
- `.claude-plugin/plugin.json` — Plugin manifest listing the three agent profiles under `./agents/`.
- `AGENTS.md` and `CLAUDE.md` — Root prompt entrypoint (`CLAUDE.md` delegates via `@AGENTS.md`).
- `agents/{architecture-planner,project-operator,workspace-auditor}.md` — Compiled agent profiles.
- `.mcp.json` — `stdio` MCP server configuration (`disabled: true`).
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `claude-code` is in `harnesses.enabled`.

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Open the `agent-workspace-arch` root folder in Claude Code. Root `CLAUDE.md` delegates directly to `@AGENTS.md`, and `.agents/skills/` is immediately available.
- **Global skill wiring:** Preview, apply, or remove the global mount under `~/.claude/skills-agent-workspace-arch`:

```bash
node core/cli.mjs wire --harnesses claude-code
node core/cli.mjs wire --apply --harnesses claude-code
node core/cli.mjs wire --unwire --harnesses claude-code
```

## Configuring MCP Servers

`adapters/claude-code/.mcp.json` declares the three core servers with `"type": "stdio"` and `"disabled": true`:

```json
{
  "mcpServers": {
    "repertory": {
      "type": "stdio",
      "command": "node",
      "args": ["./mcp/repertory/server.mjs", "--project-root", "${CLAUDE_PLUGIN_ROOT}/../.."],
      "disabled": true
    }
  }
}
```

### Known Packaging Gap and Workaround
Note: `adapters/claude-code/.mcp.json` currently uses `./mcp/<server>/server.mjs` and `${CLAUDE_PLUGIN_ROOT}/../..`, which assumes Claude Code starts with the workspace root as working directory and expects the plugin to live two levels beneath the workspace root.
- **Workaround:** Run Claude Code from the `agent-workspace-arch` workspace root, or point a local/personal Claude MCP entry directly to the workspace's `mcp/<server>/server.mjs` and `--project-root` in your user config rather than loading `adapters/claude-code/` as an isolated standalone plugin directory.

## Capability Mappings

- **Models:** `fast` -> `haiku`, `balanced` -> `sonnet`, `reasoning` -> `opus`, `inherit` -> `inherit`
- **Tools:** `read` -> `Read`, `grep` -> `Grep`, `glob` -> `Glob`, `edit` -> `Edit`, `write` -> `Write`, `bash` -> `Bash`, `web` -> `WebSearch`, `mcp` -> `MCP`

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Open the workspace root in Claude Code and verify `CLAUDE.md` -> `@AGENTS.md` loads Prompt 0 rules.
3. Status: apply the MCP path workaround above if your client changes its working directory.

## Per-Machine Selection

- To enable or restrict `claude-code` per machine without editing tracked `workspace.json`, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.agent-workspace-arch/config.json` or `workspace.local.json`, then run `node core/cli.mjs sync` ([`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).
- [Central Documentation Index](../../README.md)
