# Modular Architecture & 3-Tier Configuration

`ai-agents_workbench` has **9 independent modules** and a **3-tier configuration hierarchy**. The operator can change modules, skills, harnesses, private catalogs, and personal MCP servers. The change applies to the global scope or to one checkout. Tracked repository files stay the same, and `DRIFT-001` cannot fail.

## 1. Modular Application Model (`core/modules/registry.mjs`)

All 9 modules are declared in `core/modules/registry.mjs` and listed under `<modules>` in [`maps/workspace.xml`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/maps/workspace.xml). Every optional module depends on `core-governance` and defaults to `enabled: true`.

| Module ID | Required | Controlled Paths | Supported Options | Behavior When Disabled or Filtered |
|---|---|---|---|---|
| `core-governance` | Yes | `AGENTS.md`, `CLAUDE.md`, `rules/` | `enabled: true` only | Cannot be disabled. Setting `enabled: false` in any tier throws an error and exits `1`. |
| `skills` | No | `skills/` | `enabled`, `include`, `exclude` | Filters core and external skill slugs during `sync` and `wire`. When `enabled: false`, `sync` clears managed skill mounts and `wire --apply` is blocked (`--unwire` stays allowed). |
| `agents` | No | `agents/` | `enabled`, `include`, `exclude` | Filters first-party agent profiles loaded from `agents/`. |
| `mcp` | No | `mcp/` | `enabled`, `servers: { <name>: boolean }` | Toggles built-in servers (`repertory`, `sec-scanner`, `workspace-ops`) and user-registered local servers. When `enabled: false`, `.agents/local-mcp/` is removed. |
| `kb` | No | `demo-kb/`, `my-knowledge/` | `enabled`, `demoCatalog`, `userCatalog` | Toggles `demo-kb/catalog.json` (`demoCatalog`) and `my-knowledge/catalog.json` (`userCatalog`). When `enabled: false`, `kb` queries and `repertory` lookups return zero entries. |
| `repositories` | No | `sources/`, `overrides/` | `enabled`, `include`, `exclude` | Filters quarantined repositories under `sources/` by folder name. When `enabled: false`, `scan` skips external repositories (`skipped: true`) and `sync` projects zero external skills. |
| `harnesses` | No | `adapters/` | `enabled` (`boolean` or `string[]`) | Overrides which target harnesses (`antigravity`, `claude-code`, `codex`, `opencode`, `dsh`, `chatgpt`) receive runtime mounts during `sync`. |
| `auditing` | No | `core/audit/` | `enabled` (`boolean`) | Represents the opt-in auditing subsystem governed by `ORG-010` (`auditing.automaticRoutineAudits: false`). |
| `scaffolding` | No | `core/scaffold/` | `enabled` (`boolean`) | When `enabled: false`, `node core/cli.mjs scaffold` exits `1` before creating project files. |

## 2. Three-Tier Configuration Precedence (`core/config/index.mjs`)

`loadEffectiveConfig` resolves settings from lowest to highest precedence:

1. **Tier 1 — Tracked `workspace.json` (`schemaVersion: "workspace/5"`):** Shared baseline committed to the repository.
2. **Tier 2 — Global User Config (`schemaVersion: "global-config/1"`):** Machine-wide user file at `~/.ai-agents_workbench/config.json`. `AIW_GLOBAL_CONFIG` or `--config <path>` can replace this path. The file uses [`rules/org-policy/global-config.schema.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/rules/org-policy/global-config.schema.json). See the template in [`workspace.global.example.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/workspace.global.example.json).
3. **Tier 3 — Local Checkout Override (`workspace.local.json`):** Gitignored file (`schemaVersion: "global-config/1"`) at the repository root for checkout-specific overrides.

### Merge Rules Across Tiers

- **`modules.<id>`:** Applied in order `default -> workspace -> global -> local`.
- **`harnesses.enabled` and `modules.harnesses.enabled`:** Higher tiers replace the active harness list (`local > global > workspace`). Runtime `sync` intersects the resolved list with harnesses declared in `workspace.json`.
- **`modules.mcp.servers`:** Per-server boolean flags merge by server name across tiers.
- **Personal `mcp.servers` array:** Merged by `name` across `global -> local`. `local` wins when the `name` matches. `modules.mcp.servers[name] !== false` then filters the result.
- **`kb.extraCatalogs`:** Deduplicated union across `workspace -> global -> local` (unless `modules.kb.enabled === false`).

### Drift Isolation (`DRIFT-001`)

Tracked files in `adapters/` and `maps/` always compile only from Tier 1 (`workspace.json`) with `{ ignoreGlobal: true }`. Personal overrides in Tier 2 or Tier 3 cannot enter tracked files. They cannot break `node core/cli.mjs sync --check` or `DRIFT-001`.

When global or local user overrides are present (`hasUserOverrides: true`), `node core/cli.mjs sync` writes gitignored runtime outputs:
- `.agents/runtime-config.json` (`schemaVersion: "runtime-config/1"`) containing the resolved modules, effective harnesses, extra catalogs, and local MCP server names.
- `.agents/local-mcp/` containing client-specific configs for personal MCP servers (when `modules.mcp.enabled !== false` and at least one active personal server is configured).

When you remove all global and local overrides and re-run `sync`, `.agents/runtime-config.json` is removed automatically.

## 3. Managing Config and Modules via CLI

Use `node core/cli.mjs` (or `npm run modules` / `npm run config`) to inspect and update configuration without hand-editing JSON:

```bash
# Inspect resolved config path, effective settings, and module states
node core/cli.mjs config path --global
node core/cli.mjs config show
node core/cli.mjs modules list

# Initialize global (~/.ai-agents_workbench/config.json) or local (workspace.local.json)
node core/cli.mjs config init --global
node core/cli.mjs config init --local
# Pass --force to overwrite an existing config file

# Toggle optional modules (defaults to --global; pass --local for workspace.local.json)
node core/cli.mjs modules disable kb --global
node core/cli.mjs modules enable kb --global
node core/cli.mjs modules disable scaffolding --local
```

### Environment Variables & Per-Invocation Flags

- `--config <path>`: Use this flag with `modules`, `config`, `sync`, `wire`, `scan`, `kb`, `audit`, and `scaffold`. It selects a specific global config file.
- `AIW_GLOBAL_CONFIG=<path>`: Replaces the default `~/.ai-agents_workbench/config.json` path for all commands.
- `AIW_IGNORE_GLOBAL_CONFIG=1`: Ignores the Tier 2 global config for one run. Tier 1 (`workspace.json`) and Tier 3 (`workspace.local.json`) stay active.
- `--json`: Supported on `modules list|enable|disable` and `config show|init|path` for machine-readable output.

> **Important:** After you change `modules` or `harnesses` in the global or local config, run `node core/cli.mjs sync`. The command updates `.agents/skills/`, `.agents/runtime-config.json`, and `.agents/local-mcp/`.

## 4. Practical Recipes

### Skills-Only Mode

Keep governance rules and core skills active while disabling KB, external repositories, MCPs, and scaffolding in `~/.ai-agents_workbench/config.json`:

```json
{
  "schemaVersion": "global-config/1",
  "modules": {
    "core-governance": { "enabled": true },
    "skills": { "enabled": true },
    "agents": { "enabled": false },
    "mcp": { "enabled": false },
    "kb": { "enabled": false },
    "repositories": { "enabled": false },
    "harnesses": { "enabled": true },
    "auditing": { "enabled": true },
    "scaffolding": { "enabled": false }
  }
}
```

Then run `node core/cli.mjs sync`.

### Filter Individual Skills or Toggle Built-In MCP Servers

Use `include` or `exclude` arrays on `skills`, `agents`, or `repositories`, and per-server booleans on `mcp.servers`:

```json
{
  "schemaVersion": "global-config/1",
  "modules": {
    "skills": {
      "enabled": true,
      "include": ["spec-driven-change", "review-diff"]
    },
    "mcp": {
      "enabled": true,
      "servers": {
        "repertory": true,
        "sec-scanner": false,
        "workspace-ops": true
      }
    }
  }
}
```

If both `include` and `exclude` are set, `include` selects candidates first and `exclude` removes matches from that set.

### Limit Active Harnesses Per Machine

Restrict skill mounts and local MCP output to only the clients installed on your machine without editing tracked `workspace.json`:

```json
{
  "schemaVersion": "global-config/1",
  "modules": {
    "harnesses": {
      "enabled": ["codex", "claude-code"]
    }
  }
}
```

Run `node core/cli.mjs sync` to update runtime mounts. `npm run sync:check` remains clean because `adapters/` stays untouched.

### Share Private BYODB Catalogs Globally

Register shared private catalogs once in `~/.ai-agents_workbench/config.json` (and optionally hide the demo corpus):

```json
{
  "schemaVersion": "global-config/1",
  "modules": {
    "kb": {
      "enabled": true,
      "demoCatalog": false,
      "userCatalog": true
    }
  },
  "kb": {
    "extraCatalogs": [
      "../shared-repertory/catalog.json"
    ]
  }
}
```

Verify the loaded catalog entries with `node core/cli.mjs kb list`.

## Documentation

- [Central Documentation Index](../README.md)
