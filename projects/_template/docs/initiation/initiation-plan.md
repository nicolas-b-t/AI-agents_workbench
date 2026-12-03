# Initiation Plan - PROJECT

- **Profile:** standard
- **Non-variable baselines:** PMBOK Initiation Structure, ASD-STE100 Technical Clarity

## Interview checklist

- [ ] Primary objective and success criteria
- [ ] Deliverables and target audience
- [ ] Technical stack and environment constraints
- [ ] Operator confirmation for `mcp/repertory` domain lookup

## Scope

1. Entry instructions and global rules: [what the agent must know before it acts]
2. Skills and agents: [selected skills and profiles]
3. Tools and MCP servers: [selected servers and tools]
4. References and catalogs: [approved sources]

## Acceptance criteria

- `npm run check` passes with zero failures.
- `node core/cli.mjs audit --project . --strict` reports zero errors and zero warnings.
- No private file and no absolute operating-system path in versioned files.
- Every copied reference is recorded in `references/reference-index.md`.

## Decision record

| Date | Decision | Evidence |
|---|---|---|
| [YYYY-MM-DD] | [decision] | [link or note] |

> Documentation index: [Central documentation index](../../../docs/README.md)
