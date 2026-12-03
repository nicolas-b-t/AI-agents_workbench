# Configuring Claude Code

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the Claude Code plugin bundle under `adapters/claude-code/`:
- `.claude-plugin/plugin.json` — Plugin manifest listing the three agent profiles under `./agents/`.
- `AGENTS.md` and `CLAUDE.md` — Root prompt entrypoint (`CLAUDE.md` delegates via `@AGENTS.md`).
- `agents/{architecture-planner,project-operator,workspace-auditor}.md` — Compiled agent profiles.
- `.mcp.json` — `stdio` MCP server configuration (`disabled: true`).
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `claude-code` is in `harnesses.enabled`.

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Open the `ai-agents_workbench` root folder in Claude Code. Root `CLAUDE.md` delegates directly to `@AGENTS.md`, and `.agents/skills/` is immediately available.
- **Global skill wiring:** Preview, apply, or remove the global mount under `~/.claude/skills-ai-agents_workbench`:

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
Note: `adapters/claude-code/.mcp.json` uses `./mcp/<server>/server.mjs` and `${CLAUDE_PLUGIN_ROOT}/../..`. This configuration assumes two conditions. Claude Code starts with the workspace root as the working directory. The plugin sits two levels below the workspace root.
- **Workaround:** Run Claude Code from the `ai-agents_workbench` workspace root. As an alternative, point the local or personal Claude MCP entry to the workspace `mcp/<server>/server.mjs` and `--project-root` in your user config. Do not load `adapters/claude-code/` as an isolated plugin directory.

## Capability Mappings

- **Models:** `fast` -> `haiku`, `balanced` -> `sonnet`, `reasoning` -> `opus`, `inherit` -> `inherit`
- **Tools:** `read` -> `Read`, `grep` -> `Grep`, `glob` -> `Glob`, `edit` -> `Edit`, `write` -> `Write`, `bash` -> `Bash`, `web` -> `WebSearch`, `mcp` -> `MCP`

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Open the workspace root in Claude Code and verify `CLAUDE.md` -> `@AGENTS.md` loads Prompt 0 rules.
3. Status: apply the MCP path workaround above if your client changes its working directory.

## Per-Machine Selection

- To enable or limit `claude-code` on one machine, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.ai-agents_workbench/config.json` or `workspace.local.json`. Then run `node core/cli.mjs sync`. Tracked `workspace.json` does not change. See [`../modular-architecture-and-config.md`](../modular-architecture-and-config.md).
- [Central Documentation Index](../../README.md)
