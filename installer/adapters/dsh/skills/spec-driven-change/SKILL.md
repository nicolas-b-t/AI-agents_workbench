---
name: spec-driven-change
description: Turn ambiguous feature or refactor requests into verifiable acceptance criteria before editing code.
---

# Spec-Driven Change

Use this skill before coding substantial changes.

## Steps
1. Restate the problem statement, in-scope files, and explicit non-goals.
2. List verifiable acceptance criteria (command exit codes, schema checks, or unit tests).
3. Identify portability, context-budget, and security impacts (`PORT-001..004`, `ORG-001..016`).
4. Confirm unresolved design choices with the operator before modifying code.
5. After implementation, run the exact verification commands listed in the spec.

## DeepSeek Harness Preset
Invoke enabled Cordis MCP plugins only when requested by operator.
