# Getting Started Tutorial

This walkthrough starts from a clean checkout. It synchronizes the workspace, runs a first knowledge lookup, scaffolds a sample project, and verifies the result with an opt-in audit.

## 1. Check Node.js and Synchronize the Workspace

Open a terminal in the folder whose `package.json` names `ai-agents_workbench`. Verify Node.js 22 or later:

```bash
node --version
```

Run the single setup command:

```bash
node core/cli.mjs sync
```

`sync` reads `workspace.json`, `AGENTS.md`, `rules/`, `skills/`, `agents/`, and `mcp/`. It writes client configurations under `adapters/`, builds on-demand lookup maps under `maps/`, and projects skills into `.agents/skills/` and enabled harness skill folders. No npm packages or external accounts are required.

## 2. Query the Bundled Demo Catalog

Practice searching catalog metadata and reading bounded excerpts without loading large files directly:

```bash
node core/cli.mjs kb categories
node core/cli.mjs kb search "SSDF" --limit 5 --source demo-kb
node core/cli.mjs kb read DEMO-005 --max-bytes 512
```

Notice that `DEMO-005` (`nist-sp-800-218-ssdf-1.1-catalog.json`, 253,884 bytes) returns only 512 bytes with `"truncated": true`. See [the demo-kb lab](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md) for more exercises.

## 3. Scaffold a Sample Project

Generate a starter project in `projects/`:

```bash
node core/cli.mjs scaffold --slug sample-app --title "Sample App" --profile standard
```

Inspect the six files that the command creates under `projects/sample-app/`:

| File | Purpose |
|---|---|
| `AGENTS.md` | Compact Prompt 0 instructions enforcing the initiation interview, `mcp/repertory` confirmation, PMBOK + ASD-STE100 baselines, and Zero Token-Waste. |
| `CLAUDE.md` | Delegates Claude Code entrypoints to `@AGENTS.md`. |
| `README.md` | Project overview noting the selected profile (`light`, `standard`, or `full`). |
| `workspace.json` | Project manifest with `schemaVersion: "workspace/5"` and all automatic audit flags set to `false`. |
| `docs/initiation/initiation-plan.md` | PMBOK initiation plan and operator interview checklist. |
| `references/reference-index.md` | Metadata-only reference index initialized with `STD-PMBOK` and `STD-ASD-STE100`. |

Git ignores the content of `projects/`. You can inspect or delete `projects/sample-app/` at any time without a change to tracked files. To start a project without the CLI, copy the tracked template in `projects/_template/`.

## 4. Run an Opt-In Verification Check

Audits never run automatically in the background. Trigger them explicitly when you want verification:

```bash
npm run audit:strict
npm run check
```

`npm run check` runs `audit:strict` for organization rules, portability, context budgets, and generated-file drift, followed by the `node --test` suite.

## 5. Work With an AI Client

Open the `ai-agents_workbench` root folder in a supported client (such as Codex, Claude Code, Antigravity, or OpenCode). The client reads `AGENTS.md` (Prompt 0), which separates two flows:

- **Workspace setup and maintenance:** Ask the agent to help verify Node.js or to run `node core/cli.mjs sync`. The agent waits for your request before it runs `sync`.
- **New project initiation:** Ask the agent to start a project. The agent interviews you about goals, deliverables, audience, constraints, and profile. It asks before it queries a domain catalog.

## Module Control

- **Modules and 3-tier config:** `modules.scaffolding` gates `node core/cli.mjs scaffold` (`enabled: true` by default). `modules.kb` gates `kb` queries. To change active modules, edit `~/.ai-agents_workbench/config.json` or `workspace.local.json`, or run `node core/cli.mjs modules list|enable|disable`. See [`modular-architecture-and-config.md`](modular-architecture-and-config.md).
- **Documentation:** [Central Documentation Index](../README.md)

Next: explore [`cli-and-workflows.md`](cli-and-workflows.md) or [`knowledge-base-and-byodb.md`](knowledge-base-and-byodb.md).
