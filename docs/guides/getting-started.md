# Getting Started Tutorial

This walkthrough takes you from a clean checkout to a working workspace, runs your first knowledge lookup, scaffolds a throwaway sample project, and verifies everything with an opt-in audit.

## 1. Check Node.js and Synchronize the Workspace

Open a terminal in the folder whose `package.json` names `agent-workspace-arch`. Verify Node.js 22 or later:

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

Notice that `DEMO-005` (`nist-sp-800-218-ssdf-1.1-catalog.json`, 253,884 bytes) returns only 512 bytes with `"truncated": true`. See [the demo-kb lab](../../demo-kb/README.md) for more exercises.

## 3. Scaffold a Sample Project

Generate a disposable starter project inside gitignored `tmp/projects/`:

```bash
node core/cli.mjs scaffold --slug sample-app --title "Sample App" --profile standard
```

Inspect the six files created under `tmp/projects/sample-app/`:

| File | Purpose |
|---|---|
| `AGENTS.md` | Compact Prompt 0 instructions enforcing the initiation interview, `mcp/repertory` confirmation, PMBOK + ASD-STE100 baselines, and Zero Token-Waste. |
| `CLAUDE.md` | Delegates Claude Code entrypoints to `@AGENTS.md`. |
| `README.md` | Project overview noting the selected profile (`light`, `standard`, or `full`). |
| `workspace.json` | Project manifest with `schemaVersion: "workspace/5"` and all automatic audit flags set to `false`. |
| `docs/iniciacao/plano-iniciacao.md` | PMBOK initiation plan and operator interview checklist. |
| `referencias/indice-referencias.md` | Metadata-only reference index initialized with `STD-PMBOK` and `STD-ASD-STE100`. |

Because `tmp/` is gitignored, you can inspect or delete `tmp/projects/sample-app/` anytime without affecting tracked files.

## 4. Run an Opt-In Verification Check

Audits never run automatically in the background. Trigger them explicitly when you want verification:

```bash
npm run audit:strict
npm run check
```

`npm run check` runs `audit:strict` for organization rules, portability, context budgets, and generated-file drift, followed by the `node --test` suite.

## 5. Work With an AI Client

Open the `agent-workspace-arch` root folder in a supported client (such as Codex, Claude Code, Antigravity, or OpenCode). The client reads `AGENTS.md` (Prompt 0), which separates two distinct flows:

- **Workspace setup / maintenance:** Ask the agent to help verify Node.js or run `node core/cli.mjs sync` (it waits for your request before executing `sync`).
- **New project initiation:** Ask to start a new project; the agent interviews you about goals, deliverables, audience, constraints, and profile before writing code, and asks before querying domain catalogs.

## Module Control

- **Modules & 3-tier config:** `node core/cli.mjs scaffold` is gated by `modules.scaffolding` (`enabled: true` by default), and `kb` queries are gated by `modules.kb`. Customize active modules in `~/.agent-workspace-arch/config.json` or `workspace.local.json` via `node core/cli.mjs modules list|enable|disable`. See [`modular-architecture-and-config.md`](modular-architecture-and-config.md).
- **Documentation:** [Central Documentation Index](../README.md)

Next: explore [`cli-and-workflows.md`](cli-and-workflows.md) or [`knowledge-base-and-byodb.md`](knowledge-base-and-byodb.md).
