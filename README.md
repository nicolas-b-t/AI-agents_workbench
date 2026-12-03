# agent-workspace-arch

A portable, multi-harness workspace for AI coding agents. Author rules, skills, agent profiles, and local MCP servers once; compile them deterministically into client-specific configurations for six harnesses. The CLI runs on Node.js 22 or later with **zero external npm dependencies**.

Use this repository as a GitHub template, then adapt the rules, skills, and catalogs to your own projects.

## Use this template

**Guided option.** From a template checkout, create a separate workspace and let
the installer detect your tools, copy only public files, and verify the result:

```bash
node core/cli.mjs install --dest ../my-workspace
```

See the [installer guide](docs/guides/installer.md) for flags, selection rules,
and global options.

**Manual option.**

1. Click **Use this template → Create a new repository** (or clone this repository).
2. Rename the workspace in `package.json` (`name`) and `workspace.json` (`name`).
3. Replace the sample rules in `rules/user-global.md` and the core skills in `skills/` with your own.
4. Run `node core/cli.mjs sync` to regenerate every client adapter and XML map.
5. Commit the regenerated files and start a project with `node core/cli.mjs scaffold`.

> This template ships with a public demonstration knowledge base (`demo-kb/`) and example third-party overrides (`overrides/`). Both are optional. Remove what you do not need.

## Design principles

- **Single source of truth:** Author rules, skills, agents, and MCP definitions once; generate client adapters and XML lookup maps with `node core/cli.mjs sync`.
- **Zero npm dependencies:** Runs on standard Node.js `>=22` ESM modules without package installs or background daemons.
- **Opt-in auditing and zero token waste:** Audits run only on request or during project initiation (`automaticRoutineAudits: false`). Root `AGENTS.md` stays below 1,500 bytes, always-on rules stay below 50, and catalogs over 30 KB are queried through bounded search and excerpts.
- **Isolated `stdio` MCP servers:** Three local servers provide eight tools and default to disabled (`defaultEnabled: false`). Personal MCP endpoints stay in gitignored `.agents/local-mcp/`.
- **Manual-pull third-party quarantine:** External skill repositories are cloned manually into gitignored `sources/`, scanned fail-closed before installation, and customized only through Copy-Before-Modify under `overrides/` with an `UPSTREAM.md`.
- **Cross-OS portability (`PORT-001..004`):** Strict `LF` line endings without a UTF-8 BOM, no host-specific absolute paths, exact-case references, and no tracked symlinks.

## Requirements and quick start

1. Verify Node.js `>=22` is installed: `node --version`.
2. From the repository root, compile all adapters:

```bash
node core/cli.mjs sync
```

3. Run the full validation once when authorized:

```bash
npm run check
```

Then read [first-time setup](docs/onboarding-operator.md), [installing on your machine](docs/guides/installing-on-your-machine.md), the [harness guides](docs/guides/harnesses/README.md), and the [demo knowledge base](demo-kb/README.md).

## Repository layout

| Path | Purpose |
|---|---|
| `AGENTS.md`, `CLAUDE.md`, `workspace.json`, `workspace.global.example.json` | Compact Prompt 0 entrypoint (`< 1,500 B`), Claude entrypoint, workspace manifest (`workspace/5`), and global user config template (`global-config/1`). |
| `rules/` | Shared user-global rules, `ORG-001..016` policy definitions, context budgets, `workspace.schema.json`, and `global-config.schema.json`. |
| `skills/` | Five first-party core skills (`SKILL.md`). |
| `agents/` | Three first-party agent profiles (`AGENT.md`). |
| `core/` | Zero-dependency ESM CLI (`core/cli.mjs`), 9-module registry (`core/modules/`), 3-tier config loader (`core/config/`), multi-harness compiler, BYODB engine, scaffold generator, security scanner, wire installer, and audit modules. |
| `mcp/` | Three isolated `stdio` MCP servers (`repertory`, `sec-scanner`, `workspace-ops`), disabled by default. |
| `adapters/` | Generated client configurations and manifest (`adapters/generated-manifest.json`) for the six target harnesses. |
| `maps/` | Three lean on-demand XML maps (`workspace.xml` with `<modules>` for all 9 modules, `mcp-servers.xml`, `external-sources.xml`). |
| `demo-kb/` | Public permissive demonstration corpus (`DEMO-001..010`, documented in `demo-kb/NOTICE.md`). |
| `my-knowledge/` | BYODB entry point for private catalogs (`catalog.example.json` tracked as a template). |
| `sources/`, `overrides/` | Manual-pull quarantine for third-party repositories (`sources/` gitignored) and tracked Copy-Before-Modify overrides with `UPSTREAM.md`. |
| `docs/`, `referencias/` | Architecture, setup, BYODB, and initiation guides plus the reference metadata index (`ORG-008`). |
| `tests/` | Native `node --test` suite (36 tests across audit, compiler, KB, MCP, modules/config, portability, scaffold, sources, and wire). |
| `scripts/` | Auxiliary checks, including the public-tree guard that CI runs before the test suite. |

## CLI and npm scripts

| Command | Purpose |
|---|---|
| `node core/cli.mjs sync [--check] [--copy-links] [--config <path>]` | Compile adapters and XML maps, project skills, write `.agents/runtime-config.json` (and `.agents/local-mcp/` if needed) on user overrides, or verify zero drift (`--check`). |
| `node core/cli.mjs modules list \| enable <id> \| disable <id> [--global \| --local] [--config <path>] [--json]` | Inspect or toggle the 9 workspace modules (`core-governance` is required and cannot be disabled). |
| `node core/cli.mjs config show \| init [--global \| --local] [--force] \| path [--global \| --local] [--config <path>] [--json]` | Show the resolved 3-tier effective config, initialize global or local overrides, or print resolved config file paths. |
| `node core/cli.mjs wire [--apply \| --unwire] [--dry-run] [--copy] [--harnesses h1,h2] [--home <dir>] [--config <path>]` | Preview, install, or surgically remove global user-profile links or copies with SHA-256 ownership tracking. |
| `node core/cli.mjs scan [--config <path>] [--json]` | Scan `sources/` and `overrides/` for security risks (`SEC-001..003`), collisions, and `UPSTREAM.md` compliance. |
| `node core/cli.mjs kb list \| categories \| search <query> [--limit 5] \| read <id> [--max-bytes 4096] [--config <path>]` | Inspect `demo-kb` and configured BYODB catalogs with bounded reads. |
| `node core/cli.mjs audit [--project .] [--portability] [--strict] [--config <path>] [--json]` | Run manual opt-in audits (`ORG`, `PORT`, `DRIFT`, and context-budget checks). |
| `node core/cli.mjs scaffold --slug <kebab> --title "<title>" [--profile light\|standard\|full] [--brief <path>] [--target-dir <dir>] [--config <path>]` | Scaffold a new project using the PMBOK and ASD-STE100 baseline. `--brief` records the confirmed Markdown interview in the new project. |

Shortcut scripts in [`package.json`](package.json): `npm run sync`, `npm run sync:check`, `npm run modules`, `npm run config`, `npm run wire`, `npm run scan`, `npm run audit:portability`, `npm run audit:strict`, `npm test`, and `npm run check` (`audit:strict && npm test`).

## Modular architecture and 3-tier configuration

- **9 modules (`core/modules/registry.mjs`):** `core-governance` (`required: true`, cannot be disabled) plus 8 optional modules (`skills`, `agents`, `mcp`, `kb`, `repositories`, `harnesses`, `auditing` under `ORG-010`, and `scaffolding`). Modules support fine-grained controls such as `include`/`exclude` (`skills`, `agents`, `repositories`), per-server `mcp.servers` toggles, `kb.demoCatalog`/`kb.userCatalog`, and `harnesses.enabled`.
- **3-tier precedence (`core/config/index.mjs`):** Tracked `workspace.json` (`workspace/5`) → global user config (`~/.agent-workspace-arch/config.json`, `AWA_GLOBAL_CONFIG`, or `--config <path>`; template in `workspace.global.example.json`, schema `rules/org-policy/global-config.schema.json`) → gitignored `workspace.local.json`.
- **Drift isolation (`DRIFT-001`):** Tracked `adapters/` and `maps/` always compile from `workspace.json` alone so user overrides never break `sync --check`. Runtime overrides materialize in gitignored `.agents/runtime-config.json` (and `.agents/local-mcp/` for personal MCPs). See [`docs/guides/modular-architecture-and-config.md`](docs/guides/modular-architecture-and-config.md).

## Included core assets

### Core skills (`skills/`)
- `workspace-bootstrap`: guides first-time setup and workspace resynchronization.
- `project-initiation`: enforces the requirements interview, repertory lookup confirmation, and PMBOK + ASD-STE100 baselines.
- `spec-driven-change`: converts ambiguous change requests into verifiable acceptance criteria before editing.
- `review-diff`: reviews diffs for correctness, complexity, portability, context budgets, and test evidence.
- `external-repo-onboarding`: documents the manual-pull quarantine and `overrides/` Copy-Before-Modify workflow.

### Agent profiles (`agents/`)
- `architecture-planner` (`reasoning`, read-only): runs initiation interviews and writes verifiable specs.
- `project-operator` (`balanced`, read-write): implements approved specs, runs CLI operations, and enforces portability.
- `workspace-auditor` (`balanced`, read-only): executes opt-in `ORG`, portability, and drift audits on request.

### Isolated `stdio` MCP servers (`mcp/`, 8 tools total)
- `repertory`: `repertory_list_categories`, `repertory_search`, `repertory_read_excerpt`
- `sec-scanner`: `sec_inventory_files`, `sec_scan_secrets`, `sec_scan_static_risks`
- `workspace-ops`: `workspace_scaffold_project`, `workspace_run_audit`

### Target harnesses (`adapters/`)
The compiler emits configurations for `antigravity`, `claude-code`, `codex`, `opencode`, `dsh`, and `chatgpt`. The [harness guides](docs/guides/harnesses/README.md) document current packaging and schema limitations and the workarounds for each client.

## Quality and portability gates

- **`ORG-001..016`** ([`rules/org-policy/org-rules.json`](rules/org-policy/org-rules.json)): domain separation, directory depth `<= 4`, lowercase ASCII kebab-case names (`<= 80` chars), bounded context (`AGENTS.md < 1,500 B`, `< 50` always-on rules), opt-in auditing, disabled-by-default MCPs, and manual quarantine.
- **`PORT-001..004`** ([`core/audit/portability.mjs`](core/audit/portability.mjs)): zero host-specific OS paths, zero unexpected symlinks, strict `LF` without BOM, and exact-case path validation.
- **`DRIFT-001` and `SEC-001..003`**: zero drift between source definitions and generated `adapters/`/`maps/`, plus static security and path-escape checks on external sources.

## Documentation

- [Central documentation index](docs/README.md)
- [Educational guides and learning path](docs/guides/README.md)
- [Architecture overview](docs/arquitetura.md)
- [First-time setup](docs/onboarding-operator.md) and [advanced setup](docs/advanced-setup.md)
- [BYODB catalogs](docs/bring-your-own-database.md), [third-party sources](docs/third-party-compatibility.md), and [initiation plan template](docs/iniciacao/plano-iniciacao.md)

## Private data

`workspace.local.json`, `sources/`, `my-knowledge/catalog.json`, `my-knowledge/files/`, and `.agents/local-mcp/` are gitignored. Never commit private catalogs or credentials. See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE) for bundled third-party material.
