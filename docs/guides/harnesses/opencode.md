# Configuring OpenCode V2

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles OpenCode V2 configuration under `adapters/opencode/`:
- `AGENTS.md` — Shared Prompt 0 rules.
- `opencode.json` — OpenCode config referencing `https://opencode.ai/config.json`, `"instructions": ["AGENTS.md"]`, and `"mcp.servers"`.
- `.opencode/agents/{architecture-planner,project-operator,workspace-auditor}.md` — Compiled agent profiles.
- `skills/` — Skill mount linked (or copied with `--copy-links`) when `opencode` is in `harnesses.enabled`.

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Open the `agent-workspace-arch` root folder in OpenCode. `opencode.json` points `"instructions"` at `"AGENTS.md"`.
- **Global skill wiring:** Preview, apply, or remove the global mount under `~/.config/opencode/skills-agent-workspace-arch`:

```bash
node core/cli.mjs wire --harnesses opencode
node core/cli.mjs wire --apply --harnesses opencode
node core/cli.mjs wire --unwire --harnesses opencode
```

## Configuring MCP Servers

`adapters/opencode/opencode.json` defines local MCP servers disabled by default (`"disabled": true`):

```json
{
  "mcp": {
    "servers": {
      "repertory": {
        "type": "local",
        "command": ["node", "./mcp/repertory/server.mjs", "--project-root", "."],
        "disabled": true,
        "environment": {
          "AWA_PROJECT_ROOT": "{env:AWA_PROJECT_ROOT}"
        }
      }
    }
  }
}
```

Set `AWA_PROJECT_ROOT` in your shell environment if launching outside the workspace root, and enable individual servers explicitly in your local OpenCode configuration only when needed.

## Known Schema Gap and Workaround

Note: `core/compiler/emitters/opencode.mjs` currently emits `.opencode/agents/*.md` with:
- `permissions` as a key-value map (`edit`, `bash`) instead of an OpenCode V2 rule list,
- `bash` instead of OpenCode V2's `shell` action, and
- abstract `model` tiers (`balanced`, `reasoning`) instead of `provider/model`.

**Workaround:** Use root `AGENTS.md`, skills, and `opencode.json` MCP definitions directly. If you rely on custom `.opencode/agents/*.md` profiles in OpenCode V2 today, adapt a local copy inside your client config.

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Status: apply the agent schema workaround above when using custom agent profiles.

## Per-Machine Selection

- Limit active harnesses per machine via `modules.harnesses.enabled` (or `harnesses.enabled`) in `~/.agent-workspace-arch/config.json` or `workspace.local.json` without editing tracked `workspace.json` ([`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).
- [Central Documentation Index](../../README.md)
