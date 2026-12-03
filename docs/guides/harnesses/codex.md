# Configuring Codex (CLI & App)

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the Codex configuration under `adapters/codex/`:
- `AGENTS.md` — Shared Prompt 0 rules.
- `.codex/config.toml` — Approval policy and MCP server table (`enabled = false`).
- `.codex/agents/{architecture-planner,project-operator,workspace-auditor}.toml` — Compiled agent profiles with `model_reasoning_effort` and `developer_instructions`.
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `codex` is in `harnesses.enabled`.

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Open the `agent-workspace-arch` root folder in Codex CLI or Codex App. Codex reads root `AGENTS.md` automatically.
- **Global per-skill wiring (`v5.0.3+`):** Unlike other harnesses, `wire --harnesses codex` installs **each skill individually** into `~/.agents/skills/<skill>/` so existing personal skills in `~/.agents/skills/` stay untouched:

```bash
node core/cli.mjs wire --harnesses codex
node core/cli.mjs wire --apply --harnesses codex
node core/cli.mjs wire --unwire --dry-run --harnesses codex
node core/cli.mjs wire --unwire --harnesses codex
```

Safety checks for Codex wiring:
- If `~/.agents` or `~/.agents/skills` is a symlink/junction pointing somewhere else, `wire` reports a conflict and refuses to alter the target.
- If you previously wired Codex before `5.0.3`, run `wire --unwire --dry-run --harnesses codex` and `wire --unwire --harnesses codex` first; `--unwire` cleans owned legacy `~/.codex/skills-agent-workspace-arch` installations safely.

## Configuring Approval Policy & MCP Servers

`adapters/codex/.codex/config.toml` generates:

```toml
approval_policy = "on-request"

[mcp_servers.repertory]
command = "node"
args = ["./mcp/repertory/server.mjs", "--project-root", "."]
enabled = false
```

The same structure is emitted for `sec-scanner` and `workspace-ops`. To enable an MCP server for Codex without modifying tracked files in `adapters/codex/`, configure the server in your user-level `~/.codex/config.toml` pointing to the workspace's `mcp/<server>/server.mjs` and `--project-root`, or keep personal MCPs in `workspace.local.json` (`.agents/local-mcp/`).

## Capability Mappings & Sandbox Notes

- **Reasoning effort:** `fast` -> `low`, `balanced` -> `medium`, `reasoning` -> `high`, `inherit` -> `medium`
- **Sandboxed Codex sessions (`v5.0.2` observation):** In restricted sandboxes, Codex reads root `AGENTS.md` and guides setup, but the sandbox may block reading files or running `node --version` until you run setup commands in your terminal or grant permission.

## Verification & Status

1. Run `node core/cli.mjs wire --harnesses codex` (dry-run) to inspect target paths before `--apply`.
2. Status: root instructions and per-skill `wire`/`--unwire` are verified in isolated home profiles.

## Per-Machine Selection

- To enable or restrict `codex` per machine without editing tracked `workspace.json`, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.agent-workspace-arch/config.json` or `workspace.local.json`, then run `node core/cli.mjs sync` ([`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).
- [Central Documentation Index](../../README.md)
