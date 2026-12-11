# PROJECT (project-slug)

## Initiation and baseline standards (Prompt 0)

- Read `docs/initiation/initiation-plan.md` before you start work.
- Complete the operator interview if the plan does not record it.
- Ask the operator before you query `mcp/repertory` or `kb search` for domain standards.
- Apply PMBOK initiation governance and ASD-STE100 technical English to all project documents.

## Context and sources

- Use approved resources. Get explicit operator approval before you create a skill or subagent.
- Run audits only when the operator requests them, or at project initiation.
- Do not read raw catalog files above 30 KB. Query `mcp/repertory` or `kb search --limit 5` instead.
- Keep third-party repositories read-only. Record provenance in `UPSTREAM.md`.

## Zero token-waste rule

- Do not repeat a check that already passed.
- Read only the files that the task needs.
