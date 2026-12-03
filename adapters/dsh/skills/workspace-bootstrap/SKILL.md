---
name: workspace-bootstrap
description: Guide first-time local workspace setup and regenerate skills, adapters, and maps after changes.
---

# Workspace Bootstrap

Use `docs/onboarding-operator.md` for first-time setup. Reuse the setup already in place when you resume work.

Run `node core/cli.mjs sync` from the workspace root when the operator requests setup or synchronization. Use `scan` for source diagnostics on request. Read `docs/advanced-setup.md` when the task needs global wiring, private catalogs, or personal MCPs.

## DeepSeek Harness Preset
Invoke enabled Cordis MCP plugins only when requested by operator.
