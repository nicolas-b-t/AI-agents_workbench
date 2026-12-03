# Third-Party Compatibility & Quarantine

## Manual-Only Updates
`ai-agents_workbench` never runs automated network clones, auto-pulls, or background registries. Operators pull third-party repos manually into gitignored `sources/<repo>/`.

## Post-Update Safety Checks (`node core/cli.mjs scan`)
- Secret and hidden prompt-injection scan (`SEC-001..003`).
- Symlink containment check inside `sources/`.
- Fail-closed core collision check: an upstream skill/agent with the same slug/name as a first-party core item fails `scan` and `sync`.

Run `node core/cli.mjs sync` to install updates. It validates a staged copy of each external skill before projecting it into the local skill directories and adapters. A rejected update leaves the last approved copy installed. Changes made in `sources/` or `overrides/` take effect after a successful synchronization.

Version 6 is a clean break. It reads `.aiw-managed-*` markers only, not the v5 `.awa-*` markers. Before upgrading, use a v5 checkout to remove global wiring and stale links, then delete the generated `.agents/` directory. See [Upgrading from v5](concept.md#upgrading-from-v5). Managed links created by v6 are detached only when their `.aiw-managed-*` entry points into `sources/` or `overrides/`.

## Copy-Before-Modify (`ORG-016`)
Never mutate or truncate files inside `sources/`. To adapt upstream behavior, copy the item into `overrides/<repo>/<item>/` with an `UPSTREAM.md` sidecar recording origin, revision, and license.

## Module Filtering (`modules.repositories`)

In `~/.ai-agents_workbench/config.json` (Tier 2) or `workspace.local.json` (Tier 3), configure `modules.repositories` to control quarantined sources per machine:
- `enabled: false` (or `node core/cli.mjs modules disable repositories`) causes `scan` to skip external repositories (`skipped: true`) and `sync` to project zero external skills.
- `include` / `exclude` arrays filter external repositories under `sources/` by repository folder name during `sync`.

See [Third-Party Sources & Security Guide](guides/third-party-sources-and-security.md) and the [Central Documentation Index](README.md).
