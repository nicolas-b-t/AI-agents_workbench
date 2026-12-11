# Initiation Plan Template (`ORG-006`)

Use this file as the initiation record for a substantial project created with this workspace. Replace the bracketed placeholders and delete sections that do not apply. `node core/cli.mjs audit --strict` expects this file to exist.

## Project identity

- **Organizational track (`ORG-005` / `ORG-006`):** [light | complete]
- **Category:** [sites | apps | networks | companies | jobs | academic | labs]
- **Working directory:** `[path/to/project/]`
- **Objective:** [one paragraph describing the outcome]

## Approved scope

1. **Entry instructions and global rules:** [what the agent must know before acting]
2. **Skills and agents:** [selected skills and profiles]
3. **Tools and MCP servers:** [selected servers and tools, disabled by default]
4. **References and catalogs:** [approved sources, metadata-only when copying is not allowed]
5. **External sources:** [manual-pull sources and overrides, if any]
6. **Governance rules:** [applicable `ORG-*` IDs and deviations]

## Acceptance criteria

- `npm run check` passes with zero failures. The script runs the strict audit (rules, portability, generated-file drift, context budgets) and the `node --test tests/*.test.mjs` suite.
- `node core/cli.mjs audit --project . --strict` reports zero errors and zero warnings. The internal `ORG-001..016` rules cover directory depth `<= 4`, `AGENTS.md < 1,500 B`, and fewer than 50 first-party always-on rules.
- No private file copied from a private catalog and no absolute operating-system path in versioned files.
- Every copied reference is recorded in [`references/reference-index.md`](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/references/reference-index.md) with origin, edition or version, and local path.

## Decision record

| Date | Decision | Evidence |
|---|---|---|
| [YYYY-MM-DD] | [decision] | [link or note] |

---

> Documentation index: [Central documentation index](../README.md) · [Usage guides](../guides/README.md)
