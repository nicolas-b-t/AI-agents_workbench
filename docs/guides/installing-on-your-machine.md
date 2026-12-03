# Installing `ai-agents_workbench` on Your Machine

Installing `ai-agents_workbench` requires zero npm packages, zero accounts, and zero background daemons. A machine installation consists of placing the repository locally, running `sync` to generate client artifacts, optionally wiring skills globally into your home profile (`wire`), and configuring the AI harness you use.

## Prerequisites (Windows, macOS, Linux)

- **Node.js `>=22`**: Verify with `node --version`. If absent or below major version 22, install or select Node.js 22+, reopen your terminal, and verify again.
- **Git** (recommended): On Windows, enforce strict `LF` line endings inside this repository (`PORT-003`) before pulling or committing:
  ```bash
  git config --local core.autocrlf false
  git config --local core.eol lf
  ```
- **Windows links vs. copies**: `sync` and `wire` create directory junctions or symlinks by default. If symlinks are unavailable or you prefer physical copies, pass `--copy-links` to `sync` or `--copy` to `wire` (note: `wire` automatically falls back to tracked `copy-fallback` when symlinks fail).

## Guided Installation (New Workspace)

Start from a template checkout and let the installer create a separate workspace:

```bash
node core/cli.mjs install --dest <new-folder>
```

The installer detects Node, Git, and the six harnesses; copies only public
template files; writes a gitignored `workspace.local.json` when you select a
harness subset; runs `sync`; and verifies the result with `sync --check`, the
strict audit, and the native tests. Global config and `wire` are optional and
off by default. See the [installer guide](installer.md).

## Step 1: Place the Workspace Locally

To set up this checkout directly, clone or copy the repository to a local folder, then open a terminal in the folder whose `package.json` names `ai-agents_workbench`:

```bash
git clone <repo-url> ai-agents_workbench
cd ai-agents_workbench
```

## Step 2: Run Initial Setup (`sync`) and Verify

Run the single setup command from the repository root:

```bash
node core/cli.mjs sync
```

This compiles client configurations into `adapters/`, generates XML maps in `maps/`, and projects the five core skills into `.agents/skills/` and enabled harness skill folders.

Verify portability, strict rules, drift, and tests:

```bash
npm run check
```

## Step 3: Choose Installation Scope

### Option A: Per-Workspace (Recommended Default)
Open the `ai-agents_workbench` root folder directly in your AI client. No home-directory modifications are required; your client reads `AGENTS.md` (and `CLAUDE.md` where applicable) and the generated adapter files inside the repository.

### Option B: Global Skill Wiring (`wire`)
To expose the workspace's core skills globally across projects on your machine, preview first (`--dry-run` is the default when `--apply` is omitted), then apply for your selected harness(es):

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
[`package.json`](../../package.json) exposes `"bin": { "aiw": "./core/cli.mjs" }`. The installer can link the **installed workspace** as `aiw`: accept the interactive prompt or pass `--link-cli`. It runs `npm link` in the destination, so `aiw` works from any directory and operates on that workbench. To do it manually, run `npm link` in the installed workspace, not the template. Invoke `node core/cli.mjs` directly if you do not want global npm links.

## Step 4: Optional Global & Machine-Local Configuration

`ai-agents_workbench` resolves configuration across 3 tiers (`workspace.json` < global user config < `workspace.local.json`). User overrides stay isolated from tracked `adapters/` and `maps/`, writing runtime state to gitignored `.agents/runtime-config.json` and `.agents/local-mcp/`.

- **Initialize global user config (Tier 2):**
  ```bash
  node core/cli.mjs config init --global
  node core/cli.mjs config show
  ```
  This creates `~/.ai-agents_workbench/config.json` (template in [`workspace.global.example.json`](../../workspace.global.example.json), schema `rules/org-policy/global-config.schema.json`). Override its location with `AIW_GLOBAL_CONFIG` or `--config <path>`, or bypass it for a single run with `AIW_IGNORE_GLOBAL_CONFIG=1`.
- **Initialize local checkout override (Tier 3, gitignored):** Run `node core/cli.mjs config init --local` to create `workspace.local.json` for checkout-only overrides.
- **Toggle modules or select enabled harnesses:** Use `node core/cli.mjs modules list` and `node core/cli.mjs modules enable|disable <id> [--global | --local]` (note: `core-governance` is required and cannot be disabled), or set `modules.harnesses.enabled` to only the clients installed on your machine. Rerun `node core/cli.mjs sync` to update runtime mounts without affecting `sync --check`. See [`modular-architecture-and-config.md`](modular-architecture-and-config.md).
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
