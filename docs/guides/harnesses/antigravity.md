# Configuring Antigravity

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the Antigravity adapter under `adapters/antigravity/`:
- `.antigravity-plugin/plugin.json` — Plugin metadata (`name: "ai-agents_workbench"`, `version: "6.6.1"`).
- `rules/AGENTS.md` — Shared Prompt 0 rules compiled from root `AGENTS.md`.
- `agents/{architecture-planner,project-operator,workspace-auditor}.md` — Compiled agent profiles.
- `mcp_config.json` — MCP server definitions (`default_enabled: false`).
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `antigravity` is in `harnesses.enabled`.

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Open the `ai-agents_workbench` root folder directly in Antigravity. Antigravity reads root `AGENTS.md` and `.agents/skills/`.
- **Global skill wiring:** Preview, apply, or remove the global link under `~/.gemini/antigravity/skills-ai-agents_workbench`:

```bash
node core/cli.mjs wire --harnesses antigravity
node core/cli.mjs wire --apply --harnesses antigravity
node core/cli.mjs wire --unwire --harnesses antigravity
```

Pass `--copy` to `--apply` if you want SHA-256-tracked file copies instead of a symlink/junction.

## Configuring MCP Servers

`adapters/antigravity/mcp_config.json` declares the three core servers (`repertory`, `sec-scanner`, `workspace-ops`), all disabled by default (`ORG-012`):

```json
{
  "mcpServers": {
    "repertory": {
      "command": "node",
      "args": ["./mcp/repertory/server.mjs", "--project-root", "${PLUGIN_ROOT}/../.."],
      "default_enabled": false
    }
  }
}
```

- To enable a core server in your local Antigravity configuration, change `"default_enabled"` only in your user-managed config or in the client UI. Do not edit the generated `adapters/antigravity/mcp_config.json`; `sync --check` monitors that file for drift.
- Put personal MCP servers in the gitignored `workspace.local.json` (`mcp.servers`). `sync` writes them to the gitignored `.agents/local-mcp/`, so they cannot enter tracked files.

## Capability Mappings

`core/compiler/capabilities.mjs` maps abstract tiers and tools for Antigravity as follows:
- **Models:** `fast` -> `flash`, `balanced` -> `pro`, `reasoning` -> `pro`, `inherit` -> `inherit`
- **Tools:** `read` -> `read_file`, `grep` -> `grep_search`, `glob` -> `find_by_name`, `edit` -> `edit_file`, `write` -> `write_file`, `bash` -> `run_command`, `web` -> `search_web`, `mcp` -> `call_mcp_tool`
- **Execution policy:** `sandbox`, `auto`, `eager`, `off`

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Open the workspace in Antigravity and verify it detects `AGENTS.md` and responds to a first-time setup or `demo-kb` query without auto-running audits.
3. Status: the generated adapter is ready for a local pilot.

## Per-Machine Selection

- Limit active harnesses per machine via `modules.harnesses.enabled` (or `harnesses.enabled`) in `~/.ai-agents_workbench/config.json` or `workspace.local.json` without editing tracked `workspace.json` ([`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).
- [Central Documentation Index](../../README.md)
