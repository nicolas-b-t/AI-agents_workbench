# Educational Guides and Learning Path

These guides explain how to install, operate, customize, and verify `ai-agents_workbench`. See the [central documentation index](../README.md) for all Markdown documentation.

## 10-minute quick path

1. Complete [first-time local setup](../onboarding-operator.md) (`node --version` >= 22, then `node core/cli.mjs sync`). To create a new workspace from a template checkout, use [`node install.mjs`](installer.md) instead.
2. Review [`installing-on-your-machine.md`](installing-on-your-machine.md) and configure your client under [`harnesses/README.md`](harnesses/README.md).
3. Follow the hands-on walkthrough in [`getting-started.md`](getting-started.md) and practice catalog queries in the [demo knowledge base lab](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md).

## Feature guides

| Guide | Topics covered |
|---|---|
| [`installer.md`](installer.md) | Guided fresh-workspace installation: detection, harness selection, destination rules, public payload exclusions, `workspace.local.json` overrides, full verification, and global actions. |
| [`installing-on-your-machine.md`](installing-on-your-machine.md) | Prerequisites, local `sync`, per-workspace vs. global `wire` installs, 3-tier global/local configuration, optional `aiw` binary, updating, and uninstalling cleanly. |
| [`modular-architecture-and-config.md`](modular-architecture-and-config.md) | The 9 workspace modules (`core-governance` + 8 optional), 3-tier config precedence (`workspace.json` < global < `workspace.local.json`), `modules`/`config` CLI, and recipes. |
| [`harnesses/README.md`](harnesses/README.md) | Step-by-step client setup guides for [Antigravity](harnesses/antigravity.md), [Claude Code](harnesses/claude-code.md), [Codex](harnesses/codex.md), [OpenCode V2](harnesses/opencode.md), [DeepSeek Harness (`dsh`)](harnesses/dsh.md), and [ChatGPT Desktop](harnesses/chatgpt.md). |
| [`getting-started.md`](getting-started.md) | End-to-end tutorial: `sync`, `demo-kb` queries, scaffolding a sample project, opt-in audit, and using Prompt 0 in an AI client. |
| [`cli-and-workflows.md`](cli-and-workflows.md) | Complete CLI and npm scripts reference (including `modules` and `config`) plus operator workflows for `sync`, `wire`, `--unwire`, conflict handling, and `harnesses.enabled`. |
| [`skills-and-agents.md`](skills-and-agents.md) | The five core skills, three agent profiles, capability mapping across clients, and how to author local vs. tracked skills within `ORG-014` budgets. |
| [`knowledge-base-and-byodb.md`](knowledge-base-and-byodb.md) | Three-layer catalog discovery, keyword scoring, the `> 30 KB` read guard, pagination with `--offset`, and setting up private BYODB catalogs. |
| [`mcp-servers-and-harnesses.md`](mcp-servers-and-harnesses.md) | The three isolated `stdio` MCP servers (8 tools), personal MCP isolation via `workspace.local.json`, XML maps, and the six target harnesses. |
| [`third-party-sources-and-security.md`](third-party-sources-and-security.md) | Manual-pull quarantine under `sources/`, `scan` checks (`SEC-001..003`, collisions), staged `sync`, and `overrides/` with `UPSTREAM.md`. |
| [`auditing-and-governance.md`](auditing-and-governance.md) | Opt-in auditing (`ORG-010`), zero token-waste flags, `ORG-001..016`, `PORT-001..004`, `DRIFT-001`, context budgets, and failure troubleshooting. |

## Related references

- [Central documentation index](../README.md)
- [Product concept](../concept.md)
- [Architecture overview](../architecture.md)
- [Advanced setup and maintenance](../advanced-setup.md)
- [Initiation plan template](../initiation/initiation-plan.md)
- [Demo knowledge base](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md)
