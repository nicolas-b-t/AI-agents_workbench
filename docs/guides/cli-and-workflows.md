# CLI Reference & Operator Workflows

The examples on this page run from a source checkout. From an installed
workspace, use `node .aiw/core/cli.mjs` or the optional global `aiw` command.
Run `node install.mjs` from the distribution root to start the installer.
Run the source CLI and npm examples below from `installer/`. From an installed
workspace, use `node .aiw/core/cli.mjs` from the workspace root, or run npm
commands from `.aiw/`.

## CLI Commands

| Command & Flags | Behavior |
|---|---|
| `node core/cli.mjs --version` | Print the CLI version. |
| `node install.mjs [--dest <path>] [--harnesses h1,h2] [--copy-links] [--wire] [--wire-copy] [--global-config] [--link-cli] [--config <path>] [--home <dir>] [--yes] [--dry-run] [--json] [--install-deps]` | Creates a workspace in an empty folder. Puts the system in `.aiw/`, creates the operator folders, runs `sync`, and verifies the result. Global config, `wire`, and the global `aiw` link are opt-in. Add `--gui` for the visual installer. |
| `node core/cli.mjs sync [--check] [--copy-links] [--config <path>] [--json]` | Scans external sources, compiles `adapters/` and `maps/`, projects skills into `.agents/skills/` and enabled harnesses, and writes `.agents/runtime-config.json` (plus `.agents/local-mcp/`) when user overrides exist. `--check` verifies zero drift against tracked `workspace.json` without writing. |
| `node core/cli.mjs modules list [--config <path>] [--json]` | Lists all 9 modules (`core-governance` + 8 optional), their `enabled` status, `required` flag, and effective config source (`default`, `workspace`, `global`, or `local`). |
| `node core/cli.mjs modules enable <id> [--global \| --local] [--config <path>] [--json]` | Enables an optional module in global (`~/.ai-agents_workbench/config.json`) or local (`workspace.local.json`) config. Defaults to `--global`. |
| `node core/cli.mjs modules disable <id> [--global \| --local] [--config <path>] [--json]` | Disables an optional module in global or local config. Rejects disabling required `core-governance` with exit `1`. |
| `node core/cli.mjs config show [--config <path>] [--json]` | Displays the resolved 3-tier effective configuration (`workspace.json` < global < `workspace.local.json`). |
| `node core/cli.mjs config init [--global \| --local] [--force] [--config <path>] [--json]` | Creates a global config (`~/.ai-agents_workbench/config.json`) or local override (`workspace.local.json`) using schema `global-config/1`. Refuses overwrite unless `--force` is passed. |
| `node core/cli.mjs config path [--global \| --local] [--config <path>] [--json]` | Prints the resolved global or local config file path (respecting `AIW_GLOBAL_CONFIG` and `--config`). |
| `node core/cli.mjs wire [--apply \| --unwire] [--dry-run] [--copy] [--harnesses h1,h2] [--home <dir>] [--config <path>]` | Previews (`--dry-run` default when `--apply` is omitted), installs (`--apply`), or removes (`--unwire`) global user-profile mounts under `<home>`. `--copy` tracks SHA-256 hashes in `.aiw-managed-wire.json`. |
| `node core/cli.mjs scan [--config <path>] [--json]` | Scans `sources/` and `overrides/` for security findings (`SEC-001..003`), core name collisions, and `UPSTREAM.md` compliance. Skips cleanly if `modules.repositories.enabled` is `false`. Exits `1` if any issue is found. |
| `node core/cli.mjs kb list [--source <name>] [--config <path>]` | Lists indexed entries across `demo-kb`, `my-knowledge`, and `kb.extraCatalogs` (respecting `modules.kb`). |
| `node core/cli.mjs kb categories [--config <path>]` | Aggregates category counts and sources across all loaded catalogs. |
| `node core/cli.mjs kb search <query> [--category <cat>] [--limit 5] [--source <name>] [--config <path>]` | Searches catalog metadata (`id`, `title`, `tags`, `category`, `summary`). Default `--limit` is `5`. |
| `node core/cli.mjs kb read <id> [--max-bytes 4096] [--offset 0] [--config <path>]` | Reads a bounded byte excerpt from an entry's file (`maxBytes` capped at `16384`). |
| `node core/cli.mjs audit [--project .] [--portability] [--strict] [--config <path>] [--json]` | Runs manual opt-in audits. `--portability` runs `PORT-001..004` only. `--strict` promotes warnings (`ORG-006`, `ORG-008`) to non-zero exit failures. |
| `node core/cli.mjs scaffold --slug <kebab> --title "<title>" [--profile light\|standard\|full] [--brief <path>] [--target-dir <dir>] [--config <path>]` | Creates a starter project when `modules.scaffolding.enabled` is `true`. `--slug` must be lowercase ASCII kebab-case (`<= 64` chars). `--target-dir` defaults to `projects`. `--brief` and the MCP `briefPath` field accept an optional Markdown file in the workspace. |

## npm Script Shortcuts

| Script | Equivalent Command |
|---|---|
| `npm run install:workspace` | `node ./core/cli.mjs install` |
| `npm run install:gui` | `node ./core/cli.mjs install --gui` |
| `npm run sync` | `node ./core/cli.mjs sync` |
| `npm run sync:check` | `node ./core/cli.mjs sync --check` |
| `npm run modules` | `node ./core/cli.mjs modules list` |
| `npm run config` | `node ./core/cli.mjs config show` |
| `npm run wire` | `node ./core/cli.mjs wire` (dry-run preview) |
| `npm run scan` | `node ./core/cli.mjs scan` |
| `npm run audit:portability` | `node ./core/cli.mjs audit --portability` |
| `npm run audit:strict` | `node ./core/cli.mjs audit --project . --strict` |
| `npm test` | `node --test tests/*.test.mjs` |
| `npm run check` | `npm run audit:strict && npm test` |

## Common Operator Workflows

### 0. Creating a Fresh Workspace

From a template checkout:

```bash
node install.mjs --dest ../my-workspace
```

Use `--harnesses opencode,codex` for a non-interactive subset, `--dry-run` to
preview, and `--json` for a machine-readable report. See the
[installer guide](installer.md).

### 1. Editing Rules, Skills, or Agents
After editing `AGENTS.md`, `rules/`, `skills/`, or `agents/`:
1. Run `node core/cli.mjs sync` to regenerate `adapters/` and `maps/` and update skill mounts.
2. Run `npm run check` once when full validation is authorized. Use the text output of `scan` and `sync` for concise diagnostics.

### 2. Enabling or Disabling Target Harnesses
- **Per-machine / checkout (recommended):** Set `modules.harnesses.enabled` (for example `["codex", "claude-code"]`) in `~/.ai-agents_workbench/config.json` or `workspace.local.json`, then run `node core/cli.mjs sync`. This updates runtime skill mounts and `.agents/runtime-config.json` without modifying tracked `adapters/` or breaking `sync --check`.
- **Repository-wide baseline:** Edit `harnesses.enabled` in `workspace.json` and run `node core/cli.mjs sync` when changing the tracked default adapters. `sync` preserves `.agents/skills/` and leaves disabled adapter folders untouched.

### 3. Managing Modules & 3-Tier User Configuration
1. Initialize your global config (`~/.ai-agents_workbench/config.json`) with `node core/cli.mjs config init --global`, or copy [`workspace.global.example.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/workspace.global.example.json).
2. Run `node core/cli.mjs modules enable|disable <id> [--global | --local]` to change an optional module. Run `node core/cli.mjs config show` or `node core/cli.mjs modules list` to see the resolved state.
3. Run `node core/cli.mjs sync` to apply the module and filter changes to `.agents/`. Use `AIW_GLOBAL_CONFIG=<path>` or `--config <path>` to select a different config file. Use `AIW_IGNORE_GLOBAL_CONFIG=1` to bypass global overrides for one run. See [`modular-architecture-and-config.md`](modular-architecture-and-config.md) for details and recipes.

### 4. Safe Global Profile Wiring (`wire` / `--unwire`)
Always preview with `--dry-run` before writing to your home directory:

```bash
node core/cli.mjs wire --harnesses codex
node core/cli.mjs wire --apply --harnesses codex
node core/cli.mjs wire --unwire --dry-run --harnesses codex
node core/cli.mjs wire --unwire --harnesses codex
```

Safety guarantees built into `core/wire/index.mjs`:
- **No unmanaged overwrite:** If a destination exists and `ai-agents_workbench` does not own it, `--apply` refuses to overwrite it and exits `1`.
- **Per-skill Codex layout:** Codex skills install one by one under `~/.agents/skills/<skill>/`, and personal skills stay in place. If `~/.agents/skills` or `~/.agents` is a symlink or junction to another location, `wire` refuses the operation and does not change the target.
- **Surgical `--unwire`:** With `--copy`, `wire` records a SHA-256 hash of each installed file in `.aiw-managed-wire.json`. `--unwire` removes only unmodified managed files. It keeps every file that you added or edited after the install (`status: "removed-partial"`).
- **Conflict protection on re-apply and link conversion:** Before it re-applies `--copy` or converts a copy to a link, `wire` checks for local edits. If a file changed, the command stops and makes no change.

## Documentation

- [Central Documentation Index](../README.md)
