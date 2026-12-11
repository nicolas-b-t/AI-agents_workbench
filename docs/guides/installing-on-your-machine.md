# Installing `ai-agents_workbench` on Your Machine

This installation needs no npm packages, no account, and no background service. A machine installation has four steps. Place the repository locally. Run `sync` to generate the client files. Optionally, wire the skills to your home profile (`wire`). Configure the AI harness that you use.

For an installed workspace, read its root `README.md` for the operator
folders. Use `node .aiw/core/cli.mjs` for commands shown below. See the
[installer guide](installer.md#installed-workspace) for installed paths.

## Prerequisites (Windows, macOS, Linux)

- **Node.js `>=22`**: Verify with `node --version`. If absent or below major version 22, install or select Node.js 22+, reopen your terminal, and verify again.
- **Git** (recommended): On Windows, enforce strict `LF` line endings inside this repository (`PORT-003`) before pulling or committing:
  ```bash
  git config --local core.autocrlf false
  git config --local core.eol lf
  ```
- **Windows links and copies**: `sync` and `wire` create directory junctions or symlinks by default. If symlinks are not available, or if you want physical copies, pass `--copy-links` to `sync` or `--copy` to `wire`. When a symlink fails, `wire` falls back to the tracked `copy-fallback` mode.

## Guided Installation (New Workspace)

Start from a template checkout and let the installer create a separate workspace:

```bash
node install.mjs --dest <new-folder>
```

The installer detects Node, Git, and the six harnesses; copies only public
template files; writes `.aiw/workspace.local.json` when you select a
harness subset; runs `sync`; and verifies the result with `sync --check`, the
strict audit, and the native tests. Global config and `wire` are optional and
off by default. See the [installer guide](installer.md).

## Step 1: Place the Workspace Locally

To set up this checkout directly, clone or copy the repository to a local folder. Then open a terminal in the folder whose `package.json` names `ai-agents_workbench`:

```bash
git clone https://github.com/nicolas-b-t/AI_agents_workspace.git
cd AI_agents_workspace/installer
```

## Step 2: Run Initial Setup (`sync`) and Verify

Run the setup command from `installer/`:

```bash
node core/cli.mjs sync
```

This command compiles the client configurations into `adapters/` and the XML maps into `maps/`. It also projects the five core skills into `.agents/skills/` and into the skill folders of the enabled harnesses.

Verify portability, strict rules, drift, and tests:

```bash
npm run check
```

## Step 3: Choose Installation Scope

### Option A: Per-Workspace (Recommended Default)
Open `installer/` directly in your AI client. The client reads `AGENTS.md`
(and `CLAUDE.md` where applicable) and the generated adapter files there.

### Option B: Global Skill Wiring (`wire`)
To expose the workspace skills to all projects on your machine, preview the change first. `--dry-run` is the default when you omit `--apply`. Then apply the change for the harnesses that you select:

```bash
node core/cli.mjs wire --harnesses <harness>
node core/cli.mjs wire --apply --harnesses <harness>
```

Add `--copy` if you want SHA-256-tracked file copies instead of links. Exact `<home>` destinations (`$HOME` on Linux/macOS, `%USERPROFILE%` on Windows):

| Harness | Global `wire` Destination |
|---|---|
| `antigravity` | `~/.gemini/antigravity/skills-ai-agents_workbench` |
| `claude-code` | `~/.claude/skills-ai-agents_workbench` |
| `codex` | Per-skill `~/.agents/skills/<skill>/` (bundled `~/.codex/skills-ai-agents_workbench` cleaned on `--unwire`) |
| `opencode` | `~/.config/opencode/skills-ai-agents_workbench` |
| `dsh` | `~/.dsh/skills-ai-agents_workbench` |
| `chatgpt` | `~/.agents/skills-ai-agents_workbench` |

`wire` refuses to overwrite unmanaged directories or redirected Codex skill roots without touching your files.

### Option C: Optional Global `aiw` Command
[`package.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/package.json) exposes `"bin": { "aiw": "./core/cli.mjs" }`. Accept the prompt or pass `--link-cli` to link the installed workbench as `aiw`. To link it manually, run `npm link` from the installed `.aiw/` folder. The linked command works from any directory and uses that workbench.

## Step 4: Optional Global & Machine-Local Configuration

`ai-agents_workbench` resolves configuration across 3 tiers (`workspace.json` < global user config < `workspace.local.json`). User overrides stay isolated from tracked `adapters/` and `maps/`, writing runtime state to gitignored `.agents/runtime-config.json` and `.agents/local-mcp/`.

- **Initialize global user config (Tier 2):**
  ```bash
  node core/cli.mjs config init --global
  node core/cli.mjs config show
  ```
  This creates `~/.ai-agents_workbench/config.json` (template in [`workspace.global.example.json`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/workspace.global.example.json), schema `rules/org-policy/global-config.schema.json`). Override its location with `AIW_GLOBAL_CONFIG` or `--config <path>`, or bypass it for a single run with `AIW_IGNORE_GLOBAL_CONFIG=1`.
- **Initialize local checkout override (Tier 3, gitignored):** Run `node core/cli.mjs config init --local` to create `workspace.local.json` for checkout-only overrides.
- **Toggle modules or select enabled harnesses:** Run `node core/cli.mjs modules list` to see the state. Run `node core/cli.mjs modules enable|disable <id> [--global | --local]` to change it. `core-governance` is required and cannot be disabled. To limit the clients, set `modules.harnesses.enabled` to the clients that you installed. Run `node core/cli.mjs sync` to update the runtime mounts. This change does not affect `sync --check`. See [`modular-architecture-and-config.md`](modular-architecture-and-config.md).
- **Private knowledge (`BYODB`):** Copy `my-knowledge/catalog.example.json` to `my-knowledge/catalog.json`, or list external catalogs under `kb.extraCatalogs` in `~/.ai-agents_workbench/config.json` or `workspace.local.json`. See [`knowledge-base-and-byodb.md`](knowledge-base-and-byodb.md).
- **Personal MCP servers:** Add machine-specific servers under `mcp.servers` in global or local config (with `default_enabled: false`) and run `sync`. They compile exclusively into gitignored `.agents/local-mcp/`.

## Step 5: Updating and Uninstalling Cleanly

- **Update the workspace:**
  ```bash
  git pull --ff-only
  node core/cli.mjs sync
  npm run check
  ```
- **Uninstall global wiring safely:** Preview first, then remove managed installations without touching files you added or edited locally:
  ```bash
  node core/cli.mjs wire --unwire --dry-run --harnesses <harness>
  node core/cli.mjs wire --unwire --harnesses <harness>
  ```
  For `--copy` installs, `--unwire` checks SHA-256 hashes in `.aiw-managed-wire.json` and preserves any user-modified or post-install files (`status: "removed-partial"`). If you linked `aiw` globally, run `npm unlink -g ai-agents_workbench`, then delete the repository directory if desired.

## Step 6: Configure Your Harness

Continue with the dedicated setup guide for each client in [`harnesses/README.md`](harnesses/README.md):

| Harness | Guide |
|---|---|
| Antigravity | [`harnesses/antigravity.md`](harnesses/antigravity.md) |
| Claude Code | [`harnesses/claude-code.md`](harnesses/claude-code.md) |
| Codex (CLI & App) | [`harnesses/codex.md`](harnesses/codex.md) |
| OpenCode V2 | [`harnesses/opencode.md`](harnesses/opencode.md) |
| DeepSeek Harness (`dsh`) | [`harnesses/dsh.md`](harnesses/dsh.md) |
| ChatGPT Desktop | [`harnesses/chatgpt.md`](harnesses/chatgpt.md) |

## Documentation

- [Central Documentation Index](../README.md)
