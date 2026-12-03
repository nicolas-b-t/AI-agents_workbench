# Advanced Setup and Maintenance

## Update the Workspace

Run `node core/cli.mjs sync` after editing workspace resources or manually updating `sources/<repo>/`. It validates external skills before installing them. Run `node core/cli.mjs scan` separately to diagnose source validation issues without installing an update. See [third-party compatibility and legacy link migration](third-party-compatibility.md).

Set `harnesses.enabled` in `workspace.json` to choose adapters. The local `.agents/skills/` directory remains available. The command leaves existing files in disabled adapters untouched.

## 3-Tier Global Config & Module Toggles

Configuration resolves across three tiers (`workspace.json` < global user config < `workspace.local.json`), keeping tracked `adapters/` and `maps/` isolated from personal overrides (`DRIFT-001`):

- **Global config (Tier 2):** `~/.agent-workspace-arch/config.json` (or `AWA_GLOBAL_CONFIG`, or `--config <path>`), templated in `workspace.global.example.json` (`global-config/1`).
- **Manage config & modules via CLI:**
  - `node core/cli.mjs config init --global` (or `--local` for `workspace.local.json`)
  - `node core/cli.mjs config show` / `node core/cli.mjs config path`
  - `node core/cli.mjs modules list` / `modules enable <id>` / `modules disable <id>` (for the 9 modules; `core-governance` cannot be disabled)
- When global or local user overrides exist, `node core/cli.mjs sync` writes gitignored `.agents/runtime-config.json` (and `.agents/local-mcp/` for personal MCPs). See [Modular Architecture & 3-Tier Configuration](guides/modular-architecture-and-config.md), [CLI & Workflows](guides/cli-and-workflows.md), and the [Central Documentation Index](README.md).

## Personal MCPs and Private Knowledge

Set personal MCPs under `mcp.servers` in gitignored `workspace.local.json`, keep `default_enabled: false`, then run `sync`. The CLI writes personal MCP configurations to gitignored `.agents/local-mcp/`. See [private knowledge catalogs](bring-your-own-database.md) for the knowledge setup.

## Optional Global Wiring

Preview the paths for your selected client before applying changes. For Codex, each skill is installed directly under `~/.agents/skills/`. If that directory or its parent redirects to another location, the command reports a conflict and preserves the redirect.

```bash
node core/cli.mjs wire --harnesses codex
node core/cli.mjs wire --apply --harnesses codex
node core/cli.mjs wire --unwire --dry-run --harnesses codex
node core/cli.mjs wire --unwire --harnesses codex
```

Reapplying a managed copy reports a conflict when it would overwrite a local edit. Converting a managed copy to a link also reports a conflict when local files would be lost. Resolve the conflict before retrying.

If you used Codex global wiring before 5.0.3, use the `--unwire` preview and removal above before applying the new layout. Codex unwiring supports the old `~/.codex/skills-agent-workspace-arch` location when this workspace owns it.

## Verify Changes

Run `npm run check` for the strict audit and test suite. Use `npm run audit:strict` for the audit alone or `npm run sync:check` for generated file drift.
