# Third-Party Compatibility & Quarantine

## Manual-Only Updates
`agent-workspace-arch` never runs automated network clones, auto-pulls, or background registries. Operators pull third-party repos manually into gitignored `sources/<repo>/`.

## Post-Update Safety Checks (`node core/cli.mjs scan`)
- Secret and hidden prompt-injection scan (`SEC-001..003`).
- Symlink containment check inside `sources/`.
- Fail-closed core collision check: an upstream skill/agent with the same slug/name as a first-party core item fails `scan` and `sync`.

Run `node core/cli.mjs sync` to install updates. It validates a staged copy of each external skill before projecting it into the local skill directories and adapters. A rejected update leaves the last approved copy installed. Changes made in `sources/` or `overrides/` take effect after a successful synchronization.

When upgrading from 5.0.0, the first writable `sync` detaches managed links that point directly into `sources/` or `overrides/`. If validation fails, those legacy skills remain inactive until a successful `sync` installs an approved copy.

## Copy-Before-Modify (`ORG-016`)
Never mutate or truncate files inside `sources/`. To adapt upstream behavior, copy the item into `overrides/<repo>/<item>/` with an `UPSTREAM.md` sidecar recording origin, revision, and license.

## Module Filtering (`modules.repositories`)

In `~/.agent-workspace-arch/config.json` (Tier 2) or `workspace.local.json` (Tier 3), configure `modules.repositories` to control quarantined sources per machine:
- `enabled: false` (or `node core/cli.mjs modules disable repositories`) causes `scan` to skip external repositories (`skipped: true`) and `sync` to project zero external skills.
- `include` / `exclude` arrays filter external repositories under `sources/` by repository folder name during `sync`.

See [Third-Party Sources & Security Guide](guides/third-party-sources-and-security.md) and the [Central Documentation Index](README.md).
