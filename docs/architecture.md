# AI_agents_workspace v6.9.0 - Architecture

> Navigation: [Central documentation index](README.md) · [Modular architecture guide](guides/modular-architecture-and-config.md)

**AI_agents_workspace** is a portable workbench for AI coding agents. It helps one operator organize projects, reuse approved resources, and execute tasks with less exploration, rework, and context. The workbench organizes the rules, skills, profiles, tools, and references that clients load per task. The client, such as Codex or OpenCode, runs the agent.

## From source to configuration

The installer puts the system under `.aiw/` and leaves project work,
personal skills, MCP registrations, and resources at the operator workspace
root. CLI and MCP commands resolve these two locations from the installed
layout marker. See the [installed layout guide](guides/installer.md#installed-workspace).

| Component | Role |
|---|---|
| [`AGENTS.md`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/AGENTS.md), [`rules/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/rules/), and [`workspace.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/workspace.json) | Shared rules, the `workspace/5` manifest, and the global model [`workspace.global.example.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/workspace.global.example.json) (`rules/org-policy/global-config.schema.json`). The compact `AGENTS.md` contains the entry instructions (Prompt 0), including the initiation interview and the PMBOK and ASD-STE100 baselines. |
| [`skills/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/skills/) and [`agents/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/agents/) | Skills describe reusable procedures. Agent profiles describe roles such as auditor, architecture planner, and project operator. |
| [`core/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/core/) | CLI (`core/cli.mjs`), module registry (`core/modules/registry.mjs`), 3-tier configuration loader (`core/config/index.mjs`), and compiler. It uses Node.js 22 or later and no external dependency. |
| [`adapters/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/adapters/) and [`maps/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/maps/) | Generated configurations for six clients and three on-demand XML maps (`maps/workspace.xml` with `<modules>` listing the 9 modules, `mcp-servers.xml`, and `external-sources.xml`). |
| [`mcp/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/mcp/) | Three servers with eight tools. Each server runs in a local process and uses `stdio` to communicate with the client. Permission control depends on the execution environment. |
| [`demo-kb/`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md) and [`my-knowledge/`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/my-knowledge/README.md) | Public example catalog and optional entry point for private catalogs. Search uses metadata and opens limited excerpts of the indexed files. |
| [`sources/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/sources/) and [`overrides/`](https://github.com/nicolas-b-t/AI_agents_workspace/tree/v6.9.0/installer/overrides/) | Manual entry of external sources and customized copies with provenance records. `sync` validates external skills before installing them. |
| [`docs/`](README.md) and [`references/`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/references/reference-index.md) | Usage, setup, BYODB, and initiation documentation plus the metadata-only reference index (`ORG-008`). |
| [`install.mjs`](../install.mjs) and [`projects/`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/projects/README.md) | Root installer shortcut and the project area. `install.mjs` runs `core/cli.mjs install` with the same flags. `core/install/gui/` serves the local visual installer on `127.0.0.1`. `projects/_template/` holds the tracked project template. Each `projects/<slug>/` folder stays local. |

For example, when starting a project, the client can use the initiation skill to record objective, deliverables, and constraints. With operator authorization, the CLI or the repertory MCP queries the catalog and opens the relevant excerpt.

## Operation, reuse, and context

- **Installation and continuity.** `sync` prepares the checkout for the enabled clients. `wire` is the option for global installation. Another session of the same operator uses the project's scope, status, and decision records to resume work. Preferences and access to private catalogs are local.
- **Reuse and specialization.** When a task needs a specialized resource, consult the map or catalog. Use an approved skill, subagent, or tool. Create a skill or subagent only with explicit operator approval. To adapt a third-party resource, work in an independent copy under `overrides/<repo>/<item>/`. Record the origin, revision, license, and changes in `UPSTREAM.md`. Treat original clones in `sources/` as read-only. [Overrides guide](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/overrides/README.md)
- **Work standards.** The initiation skill applies PMBOK to the record of objective, deliverables, constraints, and acceptance criteria. The record follows the project profile. Instructions and specifications use technical English and the ASD-STE100 clarity rules. Detailed procedures live in the skills and references that the task needs. [Initiation template](initiation/initiation-plan.md) · [PMI](https://www.pmi.org/standards/pmbok) · [ASD-STE100](https://www.asd-ste100.org/)
- **On-demand lookup.** Open the [workspace map](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/maps/workspace.xml) to locate a capability. With approval to query the repertory, search the metadata for up to five results. Open only the excerpt that you select. Reads default to 4,096 bytes and stop at 16,384 bytes. For JSON or CSV catalogs above 30 KB, use catalog search. [BYODB guide](bring-your-own-database.md)

## Modular architecture and configuration precedence

The workspace has **9 modules** (`core/modules/registry.mjs`). `core-governance` is required. The other 8 modules are optional: `skills`, `agents`, `mcp`, `kb`, `repositories`, `harnesses`, `auditing` (`ORG-010`), and `scaffolding`. The `node core/cli.mjs modules list|enable|disable` and `config show|init|path` subcommands manage modules and overrides across 3 tiers (`core/config/index.mjs`):

1. **`workspace.json` (tracked):** Project baseline. It drives the tracked generation of `adapters/` and `maps/`. Local preferences cannot break `sync --check` or `DRIFT-001`.
2. **Global user configuration:** `~/.ai-agents_workbench/config.json` (or `AIW_GLOBAL_CONFIG` / `--config <path>`), with the `global-config/1` schema (`rules/org-policy/global-config.schema.json`).
3. **`workspace.local.json` (gitignored):** Overrides specific to the current checkout.

## Compilation, isolation, and verification flow

1. **Compilation (`sync`):** `core/compiler/` generates the six adapters in `adapters/` and the three maps in `maps/` from `workspace.json`. It then applies the global and local layers to the project mounts in `.agents/skills/`. The compiler respects `include`/`exclude` and `harnesses`. It does not delete personal skills.
2. **Local and private isolation:** When global or local overrides exist, `sync` writes `.agents/runtime-config.json` (gitignored) and `.agents/local-mcp/` (when personal MCPs exist). `workspace.local.json`, `my-knowledge/files/`, and the contents of `sources/` remain outside versioned adapters and maps.
3. **Full verification (`npm run check`).** Runs `audit --project . --strict` for rules, portability, generated-file drift, and context limits. Then it runs the `node --test tests/*.test.mjs` suite. Run it once when full validation is authorized.

## Optional integrations

A command-and-control (C2) framework is one possible integration for workflows that need operational coordination. Such an integration would have its own configuration, outside the workspace's default installation.

## References for evolution

| Reference | Evaluated application |
|---|---|
| [Agent Skills](https://agentskills.io/specification#progressive-disclosure) | Use brief metadata for discovery and load instructions and supporting files on demand. |
| [Claude Code subagents](https://code.claude.com/docs/en/sub-agents) | Use isolated context for a bounded task and bring only the necessary synthesis back to the main session. Measure subagent tokens too. |
| [Vale](https://vale.sh/) | Evaluate mechanical prose checks when review finds recurring problems in English instructions. |
| [Semgrep CE](https://docs.semgrep.dev/cli-reference) | Evaluate additional coverage when the existing scanner misses relevant classes in authorized code. |
| [SQLite FTS5](https://www.sqlite.org/fts5.html) | Evaluate a local index if metadata search time or quality becomes a measured bottleneck. |

The [SkillsBench](https://arxiv.org/abs/2602.12670v4) study observed a higher approval rate with curated skills in the evaluated tasks. A [context-file study](https://arxiv.org/abs/2602.11988) observed higher inference cost in the evaluated cases. For this workspace, context savings and total cost require local measurement.

## Efficiency pilot

The pilot is pending. Use a reference search in `demo-kb` and a read-only static review of a test diff with known findings. In the review, use the `sec-scanner` MCP and the `review-diff` skill to produce a synthesis with file, line, and finding.

For each scenario, make three paired comparisons between the usual flow and the flow with the curated resource. Use the same model, client, task, and artifacts. Verify the expected reference and answer in the search. In the review, verify the expected findings and count false positives. Measure time, volume read in the main session, and total tokens, including subagent tokens. Savings are demonstrated when the median total tokens falls with equal or better quality. If the client does not report total tokens, record time and volume read as partial evidence.
