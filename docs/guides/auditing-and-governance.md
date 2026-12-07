# Auditing, Portability & Governance Rules

## Opt-In Auditing & Zero Token-Waste (`ORG-010`)

Audits run **only** on explicit operator request or during new-project initiation. `workspace.json` enforces Zero Token-Waste flags:
- `auditing.automaticRoutineAudits: false`
- `auditing.perRepertoryRules: false`
- `auditing.repertoryHashing: false`
- `auditing.repertoryVisualVerification: false`

Run audits manually from the repository root:

```bash
node core/cli.mjs audit --project .
node core/cli.mjs audit --project . --strict
node core/cli.mjs audit --portability
```

## What `audit --project . --strict` Checks

`core/audit/index.mjs` combines four automated suites:

1. **Organization Policy (`core/audit/org-policy.mjs`, `ORG-001..016`):**
   - `ORG-002`: Directory depth `<= 4` from root.
   - `ORG-004`: Lowercase ASCII kebab-case filenames `<= 80` chars (except mandated ecosystem names such as `AGENTS.md`, `CLAUDE.md`, `SKILL.md`, `AGENT.md`, `UPSTREAM.md`, `NOTICE.md`, `README.md`, `package.json`, `workspace.json`, `.gitignore`, `.gitattributes`, `.editorconfig`).
   - `ORG-006` & `ORG-008`: Presence of `docs/initiation/initiation-plan.md` and `references/reference-index.md` (warnings in default mode, errors in `--strict`).
   - `ORG-010` & `ORG-012`: Opt-in audit flags and `mcp.defaultEnabled: false` in `workspace.json`.
2. **Portability (`core/audit/portability.mjs`, `PORT-001..004`):**
   - `PORT-001`: Zero host-specific absolute OS user/system paths in tracked files.
   - `PORT-002`: Zero unexpected symlinks outside gitignored mount points.
   - `PORT-003`: Strict `LF` line endings without UTF-8 BOM, plus `#!/usr/bin/env node` LF shebang on `core/cli.mjs` and `mcp/*/server.mjs`.
   - `PORT-004`: Exact-case disk paths for all `demo-kb/catalog.json` entries and MCP server entrypoints.
3. **Context-Rot Budgets (`core/audit/context-rot.mjs`, `ORG-014`):**
   - `AGENTS.md` <= `1,500` bytes.
   - Combined bullet rules in `AGENTS.md` + `rules/user-global.md` <= `49` (`< 50`).
   - Each core skill `description` <= `160` chars and body <= `8,000` chars.
4. **Drift Detection (`core/audit/index.mjs`, `DRIFT-001`):**
   - Compares generated files in `adapters/` and `maps/` against `core/compiler/` output (`sync --check`).

## Troubleshooting Common Audit Failures

| Finding | Cause | Fix |
|---|---|---|
| `PORT-003` CRLF or BOM | A Windows editor or the Git `autocrlf` option saved `\r\n` or a UTF-8 BOM. | Set `.gitattributes` and the local `git config core.autocrlf false` / `core.eol lf` options. Then convert the file to LF without a BOM. |
| `PORT-001` hardcoded OS path | An absolute home or system path appeared in a document, config, or script. | Replace it with `~`, `<home>`, or a repository-relative path. |
| `ORG-004` filename violation | Uppercase letters, spaces, or non-ASCII characters in a new filename. | Rename to lowercase ASCII kebab-case (`my-guide.md`). |
| `ORG-002` depth > 4 | Nested directory exceeds 4 levels below root. | Flatten the directory layout to depth `<= 4`. |
| `DRIFT-001` generated drift | Source rules/skills/agents/MCPs changed without re-syncing. | Run `node core/cli.mjs sync` and re-check with `npm run sync:check`. |
| `ORG-014` budget exceeded | `AGENTS.md` grew past `1,500` B or rules exceeded `49`. | Move detailed procedures into `docs/` or on-demand `skills/`. |

> **Governance Note:** `ai-agents_workbench` defines its own internal `ORG-001..016` rules in `rules/org-policy/org-rules.json`. If you adopt this workspace inside a larger organization, map these IDs to your own policy before replacing existing governance documents.

## Module Control

- **Modules:** `core-governance` (`AGENTS.md`, `CLAUDE.md`, `rules/`) is `required: true` and cannot be disabled in any config tier. `modules.auditing` represents the opt-in auditing subsystem (`core/audit/`) governed by `ORG-010` (`auditing.automaticRoutineAudits: false`). See [`modular-architecture-and-config.md`](modular-architecture-and-config.md).
- **Documentation:** [Central Documentation Index](../README.md) · [Modular Architecture & Config](modular-architecture-and-config.md) · [Third-Party Sources & Security](third-party-sources-and-security.md)
