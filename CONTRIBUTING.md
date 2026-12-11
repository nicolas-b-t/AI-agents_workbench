# Contributing

Thanks for your interest. This repository is a template and a working toolkit,
so changes must keep it portable, dependency-free, and safe to publish.

## Development setup

1. Install Node.js 22 or later and verify with `node --version`.
2. Clone the repository and run `node installer/core/cli.mjs sync`.
3. Run the full gate before you open a pull request:

```bash
npm --prefix installer run check
```

`npm --prefix installer run check` runs the strict audit (rules, portability, generated-file drift,
and context budgets) followed by the native `node --test` suite.

## What to change

- **Source of truth first.** Edit `rules/`, `skills/`, `agents/`, `mcp/`, and
  `workspace.json`. Never edit `adapters/` or `maps/` by hand; regenerate them
  with `node installer/core/cli.mjs sync`.
- **Keep it small.** `installer/AGENTS.md` must stay below 1,500 bytes and the
  first-party always-on rules below 50. Move detail into `docs/` or on-demand
  skills.
- **Stay portable.** Use `LF` line endings without a BOM, ASCII kebab-case
  names, relative paths, and no tracked symlinks.
- **No secrets.** Do not commit credentials, private catalogs, or personal
  paths. `/sources/`, `my-knowledge/catalog.json`, `workspace.local.json`, and
  `.agents/local-mcp/` are gitignored for this reason.
- **Third-party code.** Keep upstream repositories read-only in `sources/`.
  Adapt a copy under `overrides/<repo>/<item>/` and record origin, revision,
  license, and changes in `UPSTREAM.md`.

## Pull requests

- Use a focused branch and a clear title.
- Describe the problem, the change, and how you verified it.
- Include the `npm --prefix installer run check` result.
- Update the documentation when a command, default, or path changes.

## Commit messages

Use Conventional Commits, for example `fix(wire): refuse redirected skill root`.
Keep one logical change per commit.

## License

By contributing, you agree that your contribution is licensed under the
Apache License 2.0 in `LICENSE`.
