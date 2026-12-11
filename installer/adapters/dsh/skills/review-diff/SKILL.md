---
name: review-diff
description: Review code changes with prioritized findings covering correctness, portability, security, and context budgets.
---

# Diff Review Checklist

Apply engineering review discipline (aligned with `DEMO-009` Google Code Review Practices):

1. **Design & Correctness:** verify edge cases, input validation, path containment, and clean MCP teardown.
2. **Complexity:** prefer shared helpers and early returns; flag duplicated logic or hidden side effects.
3. **Portability & Budgets:** check `PORT-001..004`, strict LF, `AGENTS.md <= 1500 B`, and zero automatic audits.
4. **Tests & Verification:** verify tests ran after the final edit without skipped assertions.
5. **Output Format:** group findings by `Critical / High / Medium / Nit` with exact file paths and line numbers.

## DeepSeek Harness Preset
Invoke enabled Cordis MCP plugins only when requested by operator.
