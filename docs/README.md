# Documentation Index - AI_agents_workspace

Documentation for AI_agents_workspace v6.9.0. Run source CLI and npm examples
from `installer/`. In an installed workspace, use `node .aiw/core/cli.mjs` from
its root or run npm commands from `.aiw/`. Run `node install.mjs` from the
distribution root.

## Educational and usage guides (`docs/guides/`)

Start with [`guides/README.md`](guides/README.md) for the 10-minute quick path and the full learning index.

| Guide | Topics covered |
|---|---|
| [`guides/installer.md`](guides/installer.md) | Guided fresh-workspace installation: terminal flow, visual installer, detection, harness selection, destination rules, public payload exclusions, local overrides, full verification, and global actions. |
| [`guides/installing-on-your-machine.md`](guides/installing-on-your-machine.md) | Prerequisites, local `sync`, per-workspace vs. global `wire`, 3-tier config, and clean uninstall. |
| [`guides/getting-started.md`](guides/getting-started.md) | End-to-end walkthrough: `sync`, `demo-kb`, scaffolding, opt-in audit, and Prompt 0. |
| [`guides/cli-and-workflows.md`](guides/cli-and-workflows.md) | Complete CLI commands, `package.json` scripts, and operator workflows. |
| [`guides/modular-architecture-and-config.md`](guides/modular-architecture-and-config.md) | 9 modules (`core-governance` + 8 optional), 3-tier config precedence, `DRIFT-001` isolation, and recipes. |
| [`guides/skills-and-agents.md`](guides/skills-and-agents.md) | Five core skills, three agent profiles, capability mapping, and `ORG-014` context budgets. |
| [`guides/knowledge-base-and-byodb.md`](guides/knowledge-base-and-byodb.md) | Three-layer discovery, keyword scoring, the `> 30 KB` read guard, and BYODB setup. |
| [`guides/mcp-servers-and-harnesses.md`](guides/mcp-servers-and-harnesses.md) | Three isolated `stdio` MCP servers (8 tools), `.agents/local-mcp/`, XML maps, and six harnesses. |
| [`guides/third-party-sources-and-security.md`](guides/third-party-sources-and-security.md) | Manual quarantine under `sources/`, `scan` (`SEC-001..003`), staged `sync`, and `overrides/`. |
| [`guides/auditing-and-governance.md`](guides/auditing-and-governance.md) | Opt-in auditing (`ORG-010`), `ORG-001..016`, `PORT-001..004`, `DRIFT-001`, and troubleshooting. |

### Per-harness setup guides (`docs/guides/harnesses/`)

Index: [`guides/harnesses/README.md`](guides/harnesses/README.md) (`antigravity`, `claude-code`, `codex`, `opencode`, `dsh`, `chatgpt`).

| Harness | Guide |
|---|---|
| Antigravity | [`guides/harnesses/antigravity.md`](guides/harnesses/antigravity.md) |
| Claude Code | [`guides/harnesses/claude-code.md`](guides/harnesses/claude-code.md) |
| Codex (CLI and app) | [`guides/harnesses/codex.md`](guides/harnesses/codex.md) |
| OpenCode V2 | [`guides/harnesses/opencode.md`](guides/harnesses/opencode.md) |
| DeepSeek Harness (`dsh`) | [`guides/harnesses/dsh.md`](guides/harnesses/dsh.md) |
| ChatGPT Desktop | [`guides/harnesses/chatgpt.md`](guides/harnesses/chatgpt.md) |

## Technical documentation (`docs/`)

| Document | Scope |
|---|---|
| [`concept.md`](concept.md) | Product concept, audience, principles, name, and non-goals. |
| [`architecture.md`](architecture.md) | Architecture overview: components, 9 modules, 3-tier precedence, compilation, and verification gates. |
| [`onboarding-operator.md`](onboarding-operator.md) | First-time local setup checklist (`node >= 22`, `sync`, Prompt 0, optional global config). |
| [`advanced-setup.md`](advanced-setup.md) | Workspace updates, 3-tier global config and module toggles, personal MCPs, global `wire`, and verification. |
| [`bring-your-own-database.md`](bring-your-own-database.md) | BYODB catalog structure, `my-knowledge/`, `kb.extraCatalogs`, and `modules.kb` controls. |
| [`third-party-compatibility.md`](third-party-compatibility.md) | Manual-only `sources/`, `scan` checks, staged `sync`, `overrides/`, and `modules.repositories` filtering. |
| [`initiation/initiation-plan.md`](initiation/initiation-plan.md) | Initiation plan template (`ORG-006`) for substantial projects. |
| [`../references/reference-index.md`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/references/reference-index.md) | Metadata-only reference index template (`ORG-008`). |
| [`../projects/README.md`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/projects/README.md) | Project area: scaffold output, tracked template in `projects/_template/`, and local-project rules. |

## Demonstration corpus

[`../demo-kb/README.md`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md) documents the ten public standards used by the catalog exercises. Their licenses and upstream sources are listed in [`../demo-kb/NOTICE.md`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/NOTICE.md).
