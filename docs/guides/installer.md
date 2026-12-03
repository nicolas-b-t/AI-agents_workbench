# Installer Guide

`node core/cli.mjs install` creates a fresh `ai-agents_workbench` installation
from a public template checkout. It detects the local tools and harnesses, asks
which harnesses should use the new workspace, copies only public template files,
runs `sync`, and verifies the result.

The installer never renames the workspace. The destination keeps the name
`ai-agents_workbench`. To use a different name, edit `package.json` and
`workspace.json` after installation.

## Requirements

- Node.js 22 or newer. The installer cannot install Node because Node runs it.
- Git is optional. The installer can install it with `winget` on Windows or
  `brew` on macOS when you ask.
- Harness applications such as OpenCode, Codex, Claude Code, DeepSeek Harness,
  Antigravity, or ChatGPT are not installed by the installer. Install them
  separately and add their commands to `PATH`.

## Quick start

From a clone of the template:

```bash
node core/cli.mjs install --dest ../my-workspace
```

The installer resolves the template from its own `core/cli.mjs`, so you can run
it from any directory:

```bash
node /path/to/AI-agents_workbench/core/cli.mjs install --dest /path/to/my-workbench
```

The chosen destination receives a self-contained copy: public template files,
`core/cli.mjs`, and `package.json`. The current directory only affects relative
`--dest` paths.

The interactive flow:

1. Detect Node, Git, the package manager, and the six harnesses.
2. Ask whether to install Git if it is missing.
3. Select the harnesses.
4. Choose the destination folder.
5. Choose optional global configuration, global skill wiring, and the global `aiw` link.
6. Review the plan.
7. Copy, synchronize, and verify.

A non-interactive installation:

```bash
node core/cli.mjs install \
  --dest ../my-workspace \
  --harnesses opencode,codex \
  --copy-links \
  --link-cli \
  --yes
```

A dry run without writing:

```bash
node core/cli.mjs install --dest ../my-workspace --harnesses codex --dry-run
```

A machine-readable plan or report:

```bash
node core/cli.mjs install --dest ../my-workspace --dry-run --json
node core/cli.mjs install --dest ../my-workspace --harnesses codex --yes --json
```

## Flags

| Flag | Behavior |
|---|---|
| `--dest <path>` | Destination folder. Defaults to a sibling-safe path under your home directory. |
| `--harnesses h1,h2` | Harnesses to enable. Defaults to detected harnesses; non-interactive mode defaults to all six. |
| `--copy-links` | Pass copy mode to `sync` instead of directory links. |
| `--wire` | After installation, preview and apply global skill wiring. |
| `--wire-copy` | Use managed copies for `wire` instead of links. |
| `--global-config` | Create `~/.ai-agents_workbench/config.json` if it does not exist. Existing files are never overwritten. |
| `--link-cli` | Run `npm link` in the installed workspace so `aiw` works from any directory. Interactive mode prompts for this by default; `--yes` requires this flag. |
| `--config <path>` | Alternate global config path. |
| `--home <dir>` | Alternate home directory for detection, `wire`, and global config. |
| `--install-deps` | Install missing Git with `winget` or `brew` without prompting. |
| `--yes` | Apply without interactive prompts. |
| `--dry-run` | Print the plan and write nothing. |
| `--json` | Print JSON. Without `--yes`, this is a dry run. |
| `--merge` | Add missing files to a non-empty destination without overwriting existing files. |
| `--help` | Show the CLI help. |

## Selection model

The installer keeps the tracked `workspace.json` as the full template baseline:
all six harnesses and all nine modules.

When you select a **subset of harnesses**, the installer writes only the local
override:

```json
{
  "$schema": "./rules/org-policy/global-config.schema.json",
  "schemaVersion": "global-config/1",
  "modules": {
    "harnesses": { "enabled": ["opencode", "codex"] }
  }
}
```

This file is `workspace.local.json`, which is gitignored. `sync` uses it for
runtime skill mounts and writes `.agents/runtime-config.json`. The tracked
`adapters/` and `maps/` remain the full baseline, so `sync --check` and the full
test suite stay green.

When all six harnesses are selected, no local override is written. The new
workspace is the clean template baseline.

The installer does not enable or disable modules. All nine modules stay at the
template baseline. Use the existing module command after installation:

```bash
node core/cli.mjs modules list
node core/cli.mjs modules enable <id> --local
node core/cli.mjs modules disable <id> --local
```

The installer also reviews the three built-in MCP servers but does not toggle
them. Built-in MCP selection belongs to `workspace.json` and the tracked
compiler output. Use the [modular architecture guide](modular-architecture-and-config.md)
for module and MCP recipes.

## Payload

The installer copies only public template files. It includes `.github/`,
`core/`, `rules/`, `skills/`, `agents/`, `mcp/`, `demo-kb/`, `docs/`,
`referencias/`, `tests/`, `scripts/`, `overrides/`, and the public README,
manifest, and policy files.

It never copies:

- `.git`, `.agents`, `tmp`, or `node_modules`
- `adapters/` or `maps/`; `sync` rebuilds them in the destination
- `workspace.local.json`
- pulled repositories under `sources/`
- private catalogs under `my-knowledge/`
- internal-only paths such as `tracking/`, `auditoria/`, `historico/`,
  `docs/guides/html/`, `docs/migracao-ai-workspace.md`, and
  `docs/resource-installer-plan.md`

`my-knowledge/` is copied only as shipped: `README.md`,
`catalog.example.json`, and `files/.gitkeep`. The installer does not create
`catalog.json` or an inbox. Copy the example when you are ready to index your own
files.

## Verification

After `sync`, the installer runs:

1. `sync --check` for zero drift.
2. `node core/cli.mjs audit --project <dest> --strict` for portability, organization,
   context budgets, and drift.
3. `node --test tests/*.test.mjs` for the native test suite.

If verification fails, the installed workspace remains in place for inspection.
The installer exits with code `1` and reports the failed checks.

The initial `sync` ignores the machine global config so the new workspace is
created from its own baseline and local selection. Run `node core/cli.mjs sync`
later to apply a global config.

## Global configuration and wiring

Global actions are off by default.

- `--global-config` creates the global user config only when the file is missing.
  An existing file is never overwritten.
- `--wire` previews global skill wiring, then applies it after confirmation.
  `--wire-copy` uses managed copies with SHA-256 tracking.

The global destinations and conflict rules are in
[installing-on-your-machine.md](installing-on-your-machine.md) and
[CLI and workflows](cli-and-workflows.md).

## Logs

The installer writes:

- `tmp/install/install-<timestamp>.log` in the source checkout
- `tmp/install.log` in the new workspace

Both paths are gitignored. The final JSON report also includes the log paths.

## Non-goals

- The installer does not rename the workspace.
- It does not change the PMBOK and ASD-STE100 baselines.
- It does not create private catalogs or an inbox.
- It does not install harness applications.
- It does not update or uninstall an existing installation. Use `sync`,
  `wire --unwire`, and the module/config commands for maintenance.

## Troubleshooting

- **Destination is not empty**: choose another folder, or pass `--merge` to add
  missing files without overwriting existing ones.
- **Destination is inside the source**: choose a folder outside the template
  checkout.
- **Verification failed**: read the failed checks and the log. Fix the reported
  issue, then run `node core/cli.mjs sync` and `node core/cli.mjs audit --project . --strict`
  in the destination.
- **Global wire conflict**: remove or rename the unmanaged destination, then run
  `node core/cli.mjs wire --apply --harnesses <id>` from the new workspace.
- **Harness not detected**: install the harness and add its command to `PATH`, or
  select it manually during installation. The adapter is generated from the
  baseline regardless.
