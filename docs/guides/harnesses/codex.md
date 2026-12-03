# Configuring Codex (CLI & App)

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the Codex configuration under `adapters/codex/`:
- `AGENTS.md` — Shared Prompt 0 rules.
- `.codex/config.toml` — Approval policy and MCP server table (`enabled = false`).
- `.codex/agents/{architecture-planner,project-operator,workspace-auditor}.toml` — Compiled agent profiles with `model_reasoning_effort` and `developer_instructions`.
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `codex` is in `harnesses.enabled`.

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Open the `ai-agents_workbench` root folder in Codex CLI or Codex App. Codex reads root `AGENTS.md` automatically.
- **Global per-skill wiring:** Unlike other harnesses, `wire --harnesses codex` installs **each skill individually** into `~/.agents/skills/<skill>/` so existing personal skills in `~/.agents/skills/` stay untouched:

```bash
node core/cli.mjs wire --harnesses codex
node core/cli.mjs wire --apply --harnesses codex
node core/cli.mjs wire --unwire --dry-run --harnesses codex
node core/cli.mjs wire --unwire --harnesses codex
```

Safety checks for Codex wiring:
- If `~/.agents` or `~/.agents/skills` is a symlink/junction pointing somewhere else, `wire` reports a conflict and refuses to alter the target.
- If an owned bundled `~/.codex/skills-ai-agents_workbench` path exists, `wire --unwire --harnesses codex` removes it. The v5 path `~/.codex/skills-agent-workspace-arch` is not read by v6; use a v5 checkout to unwire it before upgrading.

## Configuring Approval Policy & MCP Servers

`adapters/codex/.codex/config.toml` generates:

```toml
approval_policy = "on-request"

[mcp_servers.repertory]
command = "node"
args = ["./mcp/repertory/server.mjs", "--project-root", "."]
enabled = false
```

The emitter writes the same structure for `sec-scanner` and `workspace-ops`. To enable an MCP server for Codex, do not edit the tracked files in `adapters/codex/`. Set the server in your user-level `~/.codex/config.toml`, and point it to the workspace `mcp/<server>/server.mjs` and `--project-root`. Alternatively, keep personal MCPs in `workspace.local.json` (`.agents/local-mcp/`).

## Capability Mappings and Sandbox Notes

- **Reasoning effort:** `fast` -> `low`, `balanced` -> `medium`, `reasoning` -> `high`, `inherit` -> `medium`
- **Sandboxed Codex sessions:** In a restricted sandbox, Codex reads the root `AGENTS.md` and guides the setup. The sandbox can block file reads and the `node --version` command. Run the setup commands in your terminal, or grant the permission.

## Verification & Status

1. Run `node core/cli.mjs wire --harnesses codex` (dry-run) to inspect target paths before `--apply`.
2. Status: root instructions and per-skill `wire`/`--unwire` are verified in isolated home profiles.

## Per-Machine Selection

- To enable or limit `codex` on one machine, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.ai-agents_workbench/config.json` or `workspace.local.json`. Then run `node core/cli.mjs sync`. Tracked `workspace.json` does not change. See [`../modular-architecture-and-config.md`](../modular-architecture-and-config.md).
- [Central Documentation Index](../../README.md)
