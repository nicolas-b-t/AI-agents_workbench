# MCP Servers, Local Isolation & Target Harnesses

`ai-agents_workbench` includes three local `stdio` MCP servers and compiles configurations for six AI coding clients from one shared definition set.

## Three Isolated `stdio` MCP Servers

All first-party MCP definitions live under `mcp/<name>/mcp.json`. They share `core/lib/mcp-stdio.mjs` for JSON-RPC `stdio` handling. The shared module also does the cleanup on `stdin` EOF, OS signals, and parent-PID watchdog checks.

| Server | Entrypoint | Tools Exposed | Purpose |
|---|---|---|---|
| `repertory` | `mcp/repertory/server.mjs` | `repertory_list_categories`, `repertory_search`, `repertory_read_excerpt` | Search loaded `demo-kb` + BYODB catalogs and read bounded excerpts (`<= 16,384` B). |
| `sec-scanner` | `mcp/sec-scanner/server.mjs` | `sec_inventory_files`, `sec_scan_secrets`, `sec_scan_static_risks` | Inventory files, scan `SEC-001..003`, and inspect `RISK-001..003` inside root. |
| `workspace-ops` | `mcp/workspace-ops/server.mjs` | `workspace_scaffold_project`, `workspace_run_audit` | Scaffold starter projects and run opt-in audits on explicit request. |

By policy (`ORG-012` and `workspace.json`), `mcp.defaultEnabled` is `false` and every server sets `default_enabled: false`. Enable servers explicitly in your client only when needed.

## Personal MCPs Isolated Outside Tracked Adapters

In an installed workspace, copy `mcp/servers.example.json` to
`mcp/servers.json` and edit its `servers` array. Run
`node .aiw/core/cli.mjs sync`. Use the file for your client in
`.aiw/runtime/local-mcp/` and enable each server in the client when needed.
The local files also include the built-in servers with arguments for this
installation.

### Source checkout

Define personal or machine-specific MCP servers in gitignored `workspace.local.json` under `mcp.servers` (keeping `default_enabled: false`). When you run `node core/cli.mjs sync`:
- Tracked files in `adapters/*` and `maps/mcp-servers.xml` include **only** the three `core` servers.
- Personal servers from `workspace.local.json` are written exclusively to gitignored `.agents/local-mcp/` (and cleaned up automatically if removed from `workspace.local.json`).

## Six Target Harnesses & XML Maps

Running `sync` generates client configurations under `adapters/` (tracked by `adapters/generated-manifest.json`) and three on-demand XML maps under `maps/`:

| Harness | Generated Output | Global `wire` Target (`<home>`) |
|---|---|---|
| `antigravity` | `adapters/antigravity/` (`.antigravity-plugin/plugin.json`, `agents/`, `rules/AGENTS.md`, `mcp_config.json`) | `~/.gemini/antigravity` |
| `claude-code` | `adapters/claude-code/` (`.claude-plugin/plugin.json`, `.mcp.json`, `AGENTS.md`, `CLAUDE.md`, `agents/`) | `~/.claude` |
| `codex` | `adapters/codex/` (`.codex/config.toml`, `.codex/agents/*.toml`, `AGENTS.md`) | `~/.codex` + per-skill `~/.agents/skills/<skill>/` |
| `opencode` | `adapters/opencode/` (`opencode.json`, `.opencode/agents/*.md`, `AGENTS.md`) | `~/.config/opencode` |
| `dsh` | `adapters/dsh/` (`AGENTS.md`, `cordis.patch.yml`, copied `skills/*/SKILL.md`) | `~/.dsh` |
| `chatgpt` | `adapters/chatgpt/` (`plugin.json`, `.agents/plugins/marketplace.json`, `mcp.json`, `AGENTS.md`) | `~/.agents` |

On-demand maps let agents discover workspace capabilities without loading all files upfront:
- `maps/workspace.xml` — Entrypoints, enabled harnesses, and links to sibling maps.
- `maps/mcp-servers.xml` — Core MCP servers, transports, and tool names.
- `maps/external-sources.xml` — Manual-source policy. Use `scan --json` for the local repository inventory.

> **Per-client setup and known gaps:** For the machine installation steps (`sync`, global `wire`, and uninstall), see [`installing-on-your-machine.md`](installing-on-your-machine.md). For the configuration of each client, see [`harnesses/README.md`](harnesses/README.md). Client guides: [Antigravity](harnesses/antigravity.md), [Claude Code](harnesses/claude-code.md), [Codex](harnesses/codex.md), [OpenCode V2](harnesses/opencode.md), [`dsh`](harnesses/dsh.md), and [ChatGPT Desktop](harnesses/chatgpt.md).
>
> Compiler generation is verified across all 6 harnesses (`38` files via `sync --check`). Two client-specific caveats remain: OpenCode V2 agent schema formatting and standalone MCP paths in ChatGPT Desktop / Claude Code plugins. Apply the workaround documented in each harness guide.

## Documentation

- [Central Documentation Index](../README.md)
- [Harness guides](harnesses/README.md)
- [Installing on your machine](installing-on-your-machine.md)
