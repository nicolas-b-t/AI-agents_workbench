# Configuring DeepSeek Harness (`dsh`)

## Generated Adapter Files

Running `node core/cli.mjs sync` compiles the `dsh` bundle under `adapters/dsh/`:
- `AGENTS.md` — Shared Prompt 0 rules.
- `cordis.patch.yml` — Plugin patch declaring the three core MCP servers (`enabled: false`).
- `skills/<skill>/SKILL.md` — Real copied skill files for all five core skills (unlike symlink-mounted adapters, `dsh` receives materialized `SKILL.md` copies inside `adapters/dsh/skills/`).

## Per-Workspace vs. Global Skill Installation

- **Per-workspace:** Point `dsh` to the `agent-workspace-arch` root or `adapters/dsh/` bundle.
- **Global skill wiring:** Preview, apply, or remove the global mount under `~/.dsh/skills-agent-workspace-arch`:

```bash
node core/cli.mjs wire --harnesses dsh
node core/cli.mjs wire --apply --harnesses dsh
node core/cli.mjs wire --unwire --harnesses dsh
```

## Configuring MCP Servers (`cordis.patch.yml`)

`adapters/dsh/cordis.patch.yml` declares the three core MCP servers disabled by default:

```yaml
plugins:
  "~@deepseek-ai/dsh-mcp-manager/server:repertory":
    enabled: false
    command: "node"
    args: ["./mcp/repertory/server.mjs", "--project-root", "."]
```

Enable specific servers only in your runtime override/config when required (`ORG-012`), and keep personal MCPs in gitignored `workspace.local.json` (compiled to `.agents/local-mcp/`).

## Model Tier Mapping

`core/compiler/capabilities.mjs` maps abstract model tiers for `dsh` as:
- `fast` -> `deepseek-chat`
- `balanced` -> `deepseek-chat`
- `reasoning` -> `deepseek-reasoner`
- `inherit` -> `deepseek-chat`

## Verification & Status

1. Confirm `node core/cli.mjs sync --check` passes (`OK`).
2. Status: the generated adapter is ready for a local pilot.

## Per-Machine Selection

- To enable or restrict `dsh` per machine without editing tracked `workspace.json`, set `harnesses.enabled` (or `modules.harnesses.enabled`) in `~/.agent-workspace-arch/config.json` or `workspace.local.json`, then run `node core/cli.mjs sync` ([`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).
- [Central Documentation Index](../../README.md)
