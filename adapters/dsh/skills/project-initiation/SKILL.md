---
name: project-initiation
description: Interview operators for new project requirements, ask before repertory lookup, and apply PMBOK plus ASD-STE100 baselines.
---

# Project Initiation (Prompt 0 Workflow)

Follow this procedure for every new project before you scaffold it or write code. On resume, read the existing initiation plan and ask only for information that is missing or changed.

## 1. Mandatory Requirements Interview
Use information that the operator already gave you. Ask for the missing items below, then confirm the complete brief with the operator before project creation.

1. Primary goal and measurable outcomes.
2. Expected deliverables and file types.
3. Target users or operators.
4. Technical constraints, target harnesses, and stack limits.
5. Organizational profile (`light`, `standard`, or `full`).

## 2. Explicit Confirmation for Knowledge Lookup
- Before opening or querying `mcp/repertory` or `kb search`, ask the operator:
  > "Should I query `mcp/repertory` (or your configured knowledge catalogs) to check relevant standards and references for this project?"
- Query via `repertory_search` / `repertory_read_excerpt` or `node core/cli.mjs kb search "<query>" --limit 5`.
- Never read raw catalog files larger than `30 KB` directly.

## 3. Non-Variable Baselines (Every Project)
Always embed in every new project regardless of category:
- **PMBOK Initiation & Governance (`REF-0358`):** create `docs/initiation/initiation-plan.md` on substantial work.
- **ASD-STE100 Clarity (`REF-0368`):** keep `AGENTS.md`, specs, and instructions unambiguous and imperative.
- **Zero Token-Waste Flags:** `automaticRoutineAudits: false`, `perRepertoryRules: false`, `repertoryHashing: false`, `repertoryVisualVerification: false`.

## 4. Scaffold Command
Save the confirmed brief as Markdown in the workspace. Pass its path as `briefPath` with `workspace_scaffold_project` or use the CLI command below. The scaffold stores the brief in the initiation plan.

```bash
node core/cli.mjs scaffold --slug <kebab-slug> --title "<Title>" --profile standard --brief <path>
```

## DeepSeek Harness Preset
Invoke enabled Cordis MCP plugins only when requested by operator.
