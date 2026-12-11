# Bring Your Own Database (BYODB)

BYODB lets the workspace use catalogs of reference files that you maintain. The CLI and `mcp/repertory` search titles, tags, categories, and summaries. They read document excerpts by entry ID, up to 16,384 bytes per request.

## Catalog locations

- The [demo catalog](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md) includes ten public references and works out of the box.
- For a local catalog, copy the [example](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/my-knowledge/catalog.example.json) to `my-knowledge/catalog.json` and place reference files in `my-knowledge/files/`. The workspace Git ignore rules cover the local catalog and files.
- For a catalog elsewhere, list its location under `kb.extraCatalogs` in `workspace.local.json`. Relative catalog locations resolve from the workspace root.

Give each entry a unique ID across your catalogs. Set its `path` relative to the directory that contains its catalog JSON. The referenced file must resolve inside that directory. If an existing repertory uses a different format, create a compatible catalog beside its files with an `entries` array.

## Global & Local `modules.kb` Configuration

You can control catalog visibility globally in `~/.ai-agents_workbench/config.json` (Tier 2) or per checkout in `workspace.local.json` (Tier 3) without editing tracked `workspace.json`:

- `modules.kb.enabled`: Set to `false` (or run `node core/cli.mjs modules disable kb`) to disable all `kb` CLI and `repertory` lookups.
- `modules.kb.demoCatalog`: Set to `false` to hide the bundled `demo-kb` entries.
- `modules.kb.userCatalog`: Set to `false` to skip `my-knowledge/catalog.json`.
- `kb.extraCatalogs`: List external catalog paths in global or local config to share private BYODB catalogs across workspaces.

See [Knowledge Base & BYODB Guide](guides/knowledge-base-and-byodb.md) and the [Central Documentation Index](README.md).
