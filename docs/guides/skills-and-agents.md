# Skills & Agent Profiles

`agent-workspace-arch` separates reusable procedures (`skills/`) from execution roles (`agents/`). Both are authored once and compiled for target clients by `core/compiler/`.

## Five Core Skills (`skills/`)

| Skill | When to Use | What It Enforces |
|---|---|---|
| `workspace-bootstrap` | First local setup or after modifying workspace definitions. | Guides Node 22+ check, `node core/cli.mjs sync`, `scan` diagnostics, and optional wiring. |
| `project-initiation` | Starting any new project before writing code. | Mandatory interview (goal, deliverables, audience, constraints, profile), confirmation before catalog lookup, and PMBOK + ASD-STE100 baselines. |
| `spec-driven-change` | Substantial features or refactors with ambiguous scope. | Restates scope and non-goals, defines verifiable acceptance criteria, checks `PORT`/`ORG` impact, and runs listed verification commands after edits. |
| `review-diff` | Reviewing pull requests or local diffs before commit/merge. | Applies `DEMO-009` review discipline grouped by `Critical / High / Medium / Nit` with file paths, line numbers, portability checks, and test evidence. |
| `external-repo-onboarding` | Pulling third-party skill/agent repos into `sources/`. | Enforces manual `git clone`/`pull`, `scan`, fail-closed collision checks, and `overrides/` Copy-Before-Modify with `UPSTREAM.md`. |

## Three Agent Profiles (`agents/`)

| Profile | `modelTier` | `readOnly` | `executionPolicy` | Abstract Tools | Role |
|---|---|---|---|---|---|
| `architecture-planner` | `reasoning` | `true` | `sandbox` | `read`, `grep`, `glob`, `web`, `mcp` | Runs requirements interviews and produces verifiable specs before edits. |
| `project-operator` | `balanced` | `false` | `auto` | `read`, `grep`, `glob`, `edit`, `write`, `bash`, `mcp` | Scaffolds projects, implements approved changes, enforces LF and kebab-case, and verifies affected behavior. |
| `workspace-auditor` | `balanced` | `true` | `sandbox` | `read`, `grep`, `glob`, `mcp` | Runs `ORG`, portability, and drift audits strictly on explicit request or project initiation. |

## Capability Mapping Across Harnesses

`core/compiler/capabilities.mjs` translates abstract `modelTier` and `tools` values to each client's native identifiers:

| Abstract Value | `antigravity` | `claude-code` | `codex` | `opencode` | `dsh` | `chatgpt` |
|---|---|---|---|---|---|---|
| `fast` / `balanced` / `reasoning` | `flash` / `pro` / `pro` | `haiku` / `sonnet` / `opus` | `low` / `medium` / `high` | `fast` / `balanced` / `reasoning` | `deepseek-chat` / `deepseek-chat` / `deepseek-reasoner` | `mini` / `default` / `reasoning` |
| `read` / `edit` / `bash` / `mcp` | `read_file` / `edit_file` / `run_command` / `call_mcp_tool` | `Read` / `Edit` / `Bash` / `MCP` | *(toml profile)* | `read` / `edit` / `bash` / `mcp` | *(skill + patch)* | *(plugin manifest)* |

> **Note:** The OpenCode V2 emitter currently writes `permissions` as a key-value map, uses `bash` instead of the `shell` action, and emits abstract `model` tiers. Apply the workaround in [`harnesses/opencode.md`](harnesses/opencode.md) when using custom agent profiles.

## Adding Custom Skills

Choose between a **local-only skill** and a **tracked first-party skill**:

- **Personal / local-only skill:** Place `<my-skill>/SKILL.md` directly inside gitignored `.agents/skills/`. `sync` tracks its own projected skills in `.awa-managed-skills.json` and preserves your local skills untouched.
- **Tracked first-party skill:** Create `skills/<kebab-slug>/SKILL.md` with YAML frontmatter (`name`, `description`) and imperative instructions. Respect `ORG-014` context budgets (`rules/org-policy/context-budgets.json`):
  - `description` <= `160` characters
  - `SKILL.md` body <= `8,000` characters
  - Keep `AGENTS.md` < `1,500` bytes and first-party always-on rules < `50`.

After an approved change to a tracked skill, use `node core/cli.mjs sync` when the operator requests synchronization. Use `npm run check` once when full validation is authorized. Update the baseline skill count only for an approved change to that baseline.

## Module Control

- **Modules:** Controlled by `modules.skills` and `modules.agents` in `~/.agent-workspace-arch/config.json` (Tier 2) or `workspace.local.json` (Tier 3). Both support `enabled` (`true`/`false`), `include`, and `exclude` slug arrays (see [`modular-architecture-and-config.md`](modular-architecture-and-config.md)).
- **Documentation:** [Central Documentation Index](../README.md) · [Modular Architecture & Config](modular-architecture-and-config.md) · [Architecture Overview](../arquitetura.md)
