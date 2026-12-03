# Workspace Agent Rules (Prompt 0)

Write instructions and specs in concise technical English (ASD-STE100).

## First local setup
- For first-time setup, find the root by `package.json` name `agent-workspace-arch` and read `docs/onboarding-operator.md`.
- Check `node --version`. If absent or below 22, explain how to install or select Node 22+ and retry.
- Recommend `node core/cli.mjs sync` from the root. Run it only on request. Confirm readiness on success. On failure, report the error and next step. Keep integrations optional.

## New-project initiation
- For each new project, interview the operator and confirm the brief before creation. On resume, read the recorded plan.
- Ask before querying `mcp/repertory` or `kb search` for domain references.
- Apply PMBOK initiation (`plano-iniciacao.md`) and ASD-STE100.

## Context and sources
- Reuse approved resources. Get explicit operator approval before you create a skill or subagent.
- Audit only on explicit request or project initiation. Keep rules common across repertories. Hash or visually verify repertory files only on request.
- Query `mcp/repertory` or `kb search --limit 5` for JSON/CSV catalogs over 30 KB. Read `maps/workspace.xml` on demand. Keep first-party always-on rules below 50.
- Keep third-party repositories read-only. Adapt copies in `overrides/` and record their origin in `UPSTREAM.md`. The operator updates sources manually. Use `sync` to validate and install updates.
