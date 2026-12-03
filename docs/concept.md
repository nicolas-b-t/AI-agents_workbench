# Concept

`AI-agents_workbench` is the operator's portable workbench for AI coding agents.

## Problem

An operator who uses several AI coding clients repeats the same rules, skills, agent profiles, MCP servers, and reference catalogs in each client. The copies diverge. Private references leak into tracked files. Context grows without control. Each client has its own configuration schema.

## Product

`AI-agents_workbench` keeps one source of truth for:

- rules and governance;
- skills and agent profiles;
- local stdio MCP servers;
- public and private reference catalogs;
- third-party sources and overrides.

It compiles that source into the native configuration of Antigravity, Claude Code, Codex, OpenCode, DeepSeek Harness, and ChatGPT. It installs a new workbench with one command and verifies the result. The harness remains the runtime. The workbench is the source.

## Audience

Operators who use more than one AI coding client and want one maintainable setup, predictable context, and isolated private data.

## Principles

1. **One source of truth.** Author once; generate every client artifact.
2. **Portable by default.** Zero npm dependencies, LF text, no host-specific paths, Windows/macOS/Linux.
3. **Private by default.** Local catalogs, quarantine sources, and personal MCP servers stay gitignored.
4. **Deterministic output.** Tracked adapters and maps compile from `workspace.json`; user overrides never create drift.
5. **Opt-in automation.** Audits run only on request or at project initiation.
6. **Bounded context.** Keep always-on rules small and read large references in excerpts.

## Name

| Surface | Value |
|---|---|
| Display name | `AI-agents_workbench` |
| GitHub repository | `AI-agents_workbench` |
| npm package | `ai-agents_workbench` |
| CLI | `aiw` |
| Global config home | `~/.ai-agents_workbench/` |
| Managed markers | `.aiw-managed-*` |
| Version | `6.1.0` |

The product version is independent of the manifest schema. `workspace.json` remains `workspace/5` because the schema did not change.

## What it is not

- Not an AI harness.
- Not an agent runtime.
- Not a model provider.
- Not a package registry.
- Not a cloud service.

## Upgrading from v5

Version 6 is a clean break. It does not read `agent-workspace-arch` configuration or `.awa-*` markers.

Before upgrading, use a v5 checkout to remove global wiring:

```bash
node core/cli.mjs wire --unwire --harnesses <harness>
```

Then remove the generated `.agents/` directory and the old global config at `~/.agent-workspace-arch/config.json` if you do not need it. The new paths are `~/.ai-agents_workbench/` and `.aiw-managed-*`.

## Install

```bash
node core/cli.mjs install --dest ../my-workbench
```

The installer detects tools and harnesses, selects the target clients, copies public files, generates adapters and maps, and verifies the result. See the [installer guide](guides/installer.md).

## Related

- [Architecture](arquitetura.md)
- [Installer guide](guides/installer.md)
- [Documentation index](README.md)
