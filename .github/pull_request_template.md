## Summary

Describe the problem and the change.

## Related issue

Closes #

## Verification

- [ ] `npm --prefix installer run check` passes (strict audit and `node --test`).
- [ ] `node installer/core/cli.mjs sync --check` reports `OK`.
- [ ] Source files changed first; `adapters/` and `maps/` regenerated.
- [ ] Documentation updated for any command, default, or path change.
- [ ] No secrets, private catalogs, or host-specific absolute paths added.

## Notes

Anything reviewers should know: trade-offs, follow-ups, or platform caveats.
