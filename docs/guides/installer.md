# Installer Guide

`node install.mjs` creates a fresh `ai-agents_workbench` installation
from a public checkout or an extracted release archive. It detects the local tools and harnesses, asks
which harnesses use the new workspace, copies only public template files,
runs `sync`, and verifies the result.

Do you prefer a screen instead of the terminal? Run the visual installer:

```bash
node install.mjs --gui
```

The command starts a local server on `127.0.0.1` and opens the browser. It
offers the same steps and flags as the terminal flow. You can also start it
with a double-click on `install.cmd` (Windows), `install.command` (macOS), or
`install.sh` (Linux). See [Visual installer](#visual-installer) for details.

Choose a new or empty destination folder. Use its `README.md` to get started.

## Requirements

- Node.js 22 or newer. The installer cannot install Node because Node runs it.
- Git is optional. The installer can install it with `winget` on Windows or
  `brew` on macOS when you ask.
- Harness applications such as OpenCode, Codex, Claude Code, DeepSeek Harness,
  Antigravity, or ChatGPT are not installed by the installer. Install them
  separately and add their commands to `PATH`.

## Quick start

From the distribution root:

```bash
node install.mjs --dest ../my-workspace
```

The launcher locates `installer/` and the shared `docs/` relative to its own
file. Run it from any directory using an absolute path:

```bash
node /path/to/AI_agents_workspace/install.mjs --dest /path/to/my-workbench
```

The destination receives a self-contained system in `.aiw/` and four
operator folders at the root. Relative `--dest` paths start from the current
directory. The destination must be outside the distribution and cannot contain it.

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
node install.mjs \
  --dest ../my-workspace \
  --harnesses opencode,codex \
  --copy-links \
  --yes
```

A dry run without writing:

```bash
node install.mjs --dest ../my-workspace --harnesses codex --dry-run
```

A machine-readable plan or report:

```bash
node install.mjs --dest ../my-workspace --dry-run --json
node install.mjs --dest ../my-workspace --harnesses codex --yes --json
```

## Visual installer

Use the visual installer when you prefer a screen to terminal prompts. AI
agents and headless machines keep the terminal flow.

```bash
node install.mjs --gui
```

The command starts an HTTP server on `127.0.0.1` with a random port and opens
the default browser. The flow has four steps:

1. **Environment.** Shows Node.js, Git, the system, and the detected harnesses.
2. **Configure.** Selects the destination, the harnesses, the optional steps,
   and the verification level.
3. **Review.** Shows the plan, the wire targets, and the commands that will run.
4. **Install.** Shows the phase progress, the live log, and the verification
   checks.

Flags:

| Flag | Behavior |
|---|---|
| `--gui` | Start the visual installer instead of the terminal flow. |
| `--port <number>` | Listen on a specific port. The default is a random free port. |
| `--no-open` | Do not open the browser. Use the printed URL. |

The server accepts connections only from `127.0.0.1`, and every request needs
the session token that appears in the printed URL. The token is stored in an
`HttpOnly` cookie and in the URL. The server stops after 30 minutes without a
request, or when you click **Quit**.

If the browser does not open, copy the URL from the terminal. If a port is
busy, start again with `--port 0` or another free port. The folder dialog uses
the operating-system dialog. When the dialog is not available, type the path.

The **Environment** step shows the Git state. When Git is missing, the card
shows the exact command and an **Install Git** button. The button runs the
command with `winget` or `brew` and streams the output in the card. On Windows,
`winget` can open a permission prompt; approve it to continue.

The terminal flow installs Git only with `--install-deps`. The visual installer
never installs a harness.

The installer opens the operator workspace after a successful setup.
Use **Open folder** in the result panel to open it again.

## Flags

| Flag | Behavior |
|---|---|
| `--dest <path>` | New or empty destination folder. Defaults to a sibling-safe path under your home directory. |
| `--harnesses h1,h2` | Harnesses to enable. Defaults to detected harnesses; non-interactive mode defaults to all six. |
| `--copy-links` | Pass copy mode to `sync` instead of directory links. |
| `--wire` | After installation, preview and apply global skill wiring. |
| `--wire-copy` | Use managed copies for `wire` instead of links. |
| `--global-config` | Create `~/.ai-agents_workbench/config.json` if it does not exist. Existing files are never overwritten. |
| `--link-cli` | Run `npm link` in `.aiw/` when the installer confirms `aiw` is free on PATH and in global npm. If the check fails, remove `--link-cli` and retry. |
| `--config <path>` | Alternate global config path. |
| `--home <dir>` | Alternate home directory for detection, `wire`, and global config. |
| `--install-deps` | Install missing Git with `winget` or `brew` without prompting. |
| `--yes` | Apply without interactive prompts. |
| `--dry-run` | Print the plan and write nothing. |
| `--json` | Print JSON. Without `--yes`, this is a dry run. |
| `--gui` | Start the visual installer. See [Visual installer](#visual-installer). |
| `--port <number>` | Port for the visual installer. Defaults to a random free port. |
| `--no-open` | Do not open the browser for the visual installer. |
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

The installer writes this file to `.aiw/workspace.local.json`. `sync` uses it
for skill mounts and writes `.aiw/runtime/runtime-config.json`. The adapters
and maps under `.aiw/` use the full system baseline.

When all six harnesses are selected, no local override is written. The new
workspace is the clean template baseline.

The installer does not enable or disable modules. All nine modules stay at the
template baseline. Use the existing module command after installation:

```bash
node .aiw/core/cli.mjs modules list
node .aiw/core/cli.mjs modules enable <id> --local
node .aiw/core/cli.mjs modules disable <id> --local
```

The installer also reviews the three built-in MCP servers but does not toggle
them. Built-in MCP selection belongs to `workspace.json` and the tracked
compiler output. Use the [modular architecture guide](modular-architecture-and-config.md)
for module and MCP recipes.

## Installed workspace

The installer copies the public template, tests, scripts, and shared documentation
to `.aiw/`. The GitHub workflow stays in the distribution. `sync` generates
the adapters and maps in `.aiw/`. The root
`AGENTS.md`, `CLAUDE.md`, and `.agents/skills/` let clients discover workspace
instructions and skills.

| Folder | Contents |
| --- | --- |
| `projects/` | Your projects. The `scaffold` command places new projects here. |
| `skills/` | One folder per personal skill. Each folder contains `SKILL.md`. |
| `mcp/` | Copy `servers.example.json` to `servers.json` and enter your MCP registrations. |
| `resources/repos/` | One folder per cloned or extracted repository. |
| `resources/overrides/` | Copies of third-party resources, organized by repository and item. Keep each `UPSTREAM.md` and license. |
| `resources/knowledge/` | Reference files and an optional `catalog.json`. Entry paths resolve from the catalog folder. |

From the installed workspace root, run:

```bash
node .aiw/core/cli.mjs scan
node .aiw/core/cli.mjs sync
```

`scan` lists local repositories. Add `--json` for the full inventory.
`sync` validates repositories and projects approved skills into the enabled
clients. The local MCP files go to `.aiw/runtime/local-mcp/`. Use the file
for your client and explicitly enable the servers you need.

## Copy files from an older workspace

Install into a new or empty folder. Copy your own content using this table.

| Old location | New location |
| --- | --- |
| `projects/<name>/` | `projects/<name>/`. The new system includes its own project template. |
| Personal skills in `.agents/skills/` | `skills/`. Copy the skill folders you added yourself. |
| `sources/<repo>/` | `resources/repos/<repo>/`. Copy the repository folder. |
| Personal items in `overrides/` | `resources/overrides/`. Keep the repository and item folders. |
| `my-knowledge/catalog.json` and `my-knowledge/files/` | `resources/knowledge/`. Keep the paths inside the catalog relative to that folder. |
| `mcp.servers` entries in `workspace.local.json` | `mcp/servers.json`. Paste the entries into the `servers` array. |

Select your clients during installation. If you used extra catalogs, check
their paths in the global or local configuration. Run `sync` after copying
your files. The old workspace remains available for comparison.

## Verification

After `sync`, the installer runs:

1. `sync --check` for zero drift.
2. `node .aiw/core/cli.mjs audit --strict` for portability, organization,
   context budgets, and drift.
3. `node --test tests/*.test.mjs` for the native test suite.

If verification fails, the installed workspace remains in place for inspection.
The installer exits with code `1` and reports the failed checks.

The initial `sync` ignores the machine global config so the new workspace is
created from its own baseline and local selection. Run `node .aiw/core/cli.mjs sync`
later to apply a global config.

## Global configuration and wiring

Global actions are off by default.

The installer checks again before linking `aiw`. Run `node .aiw/core/cli.mjs`
from the new workspace to use its local command.

- `--global-config` creates the global user config only when the file is missing.
  An existing file is never overwritten.
- `--wire` previews global skill wiring, then applies it after confirmation.
  `--wire-copy` uses managed copies with SHA-256 tracking.

The global destinations and conflict rules are in
[installing-on-your-machine.md](installing-on-your-machine.md) and
[CLI and workflows](cli-and-workflows.md).

## Logs

The installer writes:

- `installer/tmp/install/install-<timestamp>.log` in the source checkout
- `.aiw/tmp/install.log` in the new workspace

Both paths are gitignored. The final JSON report also includes the log paths.

## Non-goals

- The installer does not rename the workspace.
- It does not change the PMBOK and ASD-STE100 baselines.
- It does not install harness applications.
- It does not update or uninstall an existing installation. Use `sync`,
  `wire --unwire`, and the module/config commands for maintenance.

## Troubleshooting

- **Destination is not empty**: choose an empty folder and copy your files
  after setup.
- **Destination is inside the source**: choose a folder outside the template
  checkout.
- **Verification failed**: read the failed checks and the log. Fix the reported
  issue, then run `node .aiw/core/cli.mjs sync` and `node .aiw/core/cli.mjs audit --strict`
  in the destination.
- **Global wire conflict**: remove or rename the unmanaged destination, then run
  `node .aiw/core/cli.mjs wire --apply --harnesses <id>` from the new workspace.
- **Harness not detected**: install the harness and add its command to `PATH`, or
  select it manually during installation. The adapter is generated from the
  baseline regardless.
