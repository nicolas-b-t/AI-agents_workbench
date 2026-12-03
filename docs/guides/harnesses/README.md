# Harness Configuration Guides

Each guide below explains how to configure one of the six target clients compiled from `ai-agents_workbench`. Before configuring a client, complete the steps in [installing on your machine](../installing-on-your-machine.md).

## Harness Comparison Matrix

| Harness | Adapter Folder | Primary Config File | MCP Disabled Flag | Global `wire` Destination | Audit Status | Guide |
|---|---|---|---|---|---|---|
| `antigravity` | `adapters/antigravity/` | `.antigravity-plugin/plugin.json`, `mcp_config.json` | `"default_enabled": false` | `~/.gemini/antigravity/skills-ai-agents_workbench` | Ready to configure | [`antigravity.md`](antigravity.md) |
| `claude-code` | `adapters/claude-code/` | `.claude-plugin/plugin.json`, `.mcp.json` | `"disabled": true` | `~/.claude/skills-ai-agents_workbench` | MCP path workaround | [`claude-code.md`](claude-code.md) |
| `codex` | `adapters/codex/` | `.codex/config.toml`, `.codex/agents/*.toml` | `enabled = false` | `~/.agents/skills/<skill>/` | Ready to configure | [`codex.md`](codex.md) |
| `opencode` | `adapters/opencode/` | `opencode.json`, `.opencode/agents/*.md` | `"disabled": true` | `~/.config/opencode/skills-ai-agents_workbench` | Agent schema workaround | [`opencode.md`](opencode.md) |
| `dsh` | `adapters/dsh/` | `cordis.patch.yml` | `enabled: false` | `~/.dsh/skills-ai-agents_workbench` | Ready to configure | [`dsh.md`](dsh.md) |
| `chatgpt` | `adapters/chatgpt/` | `plugin.json`, `mcp.json` | `"disabled": true` | `~/.agents/skills-ai-agents_workbench` | MCP path workaround | [`chatgpt.md`](chatgpt.md) |

## Choosing Which Harnesses to Compile & Mount

Edit `harnesses.enabled` in `workspace.json` to keep only the clients installed on your machine, then run:

```bash
node core/cli.mjs sync
```

`sync` projects skills only into `.agents/skills/` and the harnesses listed in `harnesses.enabled`, leaving disabled adapter folders untouched. To restrict active harnesses per machine without modifying tracked `workspace.json`, set `modules.harnesses.enabled` (or `harnesses.enabled`) in `~/.ai-agents_workbench/config.json` or `workspace.local.json` (see [`../modular-architecture-and-config.md`](../modular-architecture-and-config.md)).

## Documentation

- [Central Documentation Index](../../README.md)
- [Installing on your machine](../installing-on-your-machine.md)
- [MCP servers and harnesses](../mcp-servers-and-harnesses.md)
