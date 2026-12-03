# Knowledge Base Search & Bring Your Own Database (BYODB)

The knowledge subsystem (`core/kb/index.mjs`) lets operators and agents search the metadata of many catalogs. It also reads byte excerpts with a fixed limit. It does not copy private repositories and does not fill the context window.

## Three-Layer Catalog Discovery

When you run `node core/cli.mjs kb ...` or call `mcp/repertory`, the loader merges up to three sources in order:

1. **`demo-kb/catalog.json`** — Tracked public demonstration corpus (10 permissive references, `DEMO-001..010`).
2. **`my-knowledge/catalog.json`** — Optional gitignored local catalog for your own files inside `my-knowledge/files/`.
3. **`kb.extraCatalogs` in `workspace.local.json`** — Optional gitignored array of paths pointing to existing external catalogs in place (zero file copy). Relative paths resolve from the workspace root.

## How Search Scoring Works

`kb search <query>` tokenizes your query (`alphanumeric`, `_`, `-`, length >= 2) and scores each catalog entry across five fields:

| Matched Field | Weight |
|---|---|
| Exact `id` match | `+10` |
| `title` substring | `+5` |
| Any tag in `tags` | `+4` |
| `category` substring | `+3` |
| `summary` substring | `+2` |

Entries support bilingual tags (for example, `DEMO-009` includes both `"code-review"` and `"revisao de codigo"`), and `--limit` defaults to `5` results.

## Large-File Read Guard (`> 30 KB`) & Pagination

`rules/org-policy/context-budgets.json` sets `largeCatalogReadGuardBytes` to `30,720` bytes (30 KB). Some files are larger than 30 KB: `DEMO-005` (253,884 B), `DEMO-008` (341,930 B), and `DEMO-010` (413,721 B). Query these files with `kb` or `mcp/repertory`. Do not read them in full.

`kb read <id>` enforces bounded reads:
- Default `--max-bytes` is `4096`; hard cap is `16384` bytes per call.
- Use `--offset <bytes>` to page through large documents cleanly:

```bash
node core/cli.mjs kb read DEMO-005 --max-bytes 512 --offset 0
node core/cli.mjs kb read DEMO-005 --max-bytes 512 --offset 512
```

Every `path` inside a catalog is checked with `ensureWithinRoot` against the catalog's own directory so path traversal (`..`) is blocked.

## Setting Up a Private BYODB Catalog

### Option A: Local `my-knowledge/` Catalog
1. Copy `my-knowledge/catalog.example.json` to `my-knowledge/catalog.json`.
2. Place your reference files inside `my-knowledge/files/`.
3. Populate `entries` following the `kb-catalog/1` schema:

```json
{
  "schemaVersion": "kb-catalog/1",
  "name": "my-private-kb",
  "description": "Local reference index.",
  "entries": [
    {
      "id": "PRIV-001",
      "title": "Internal Security Baseline",
      "category": "security",
      "tags": ["security", "baseline"],
      "summary": "Short searchable summary of the standard.",
      "path": "./files/internal-security-baseline.md"
    }
  ]
}
```

### Option B: External Catalog In Place (Zero Copy)
Keep private files where they already live and register their catalog JSON in gitignored `workspace.local.json`:

```json
{
  "kb": {
    "extraCatalogs": [
      "../private-repertory/catalog.json"
    ]
  }
}
```

Ensure every `id` is unique across all loaded catalogs and every entry `path` resolves inside the directory containing that `catalog.json`.

## Module Control

- **Module and global config:** `modules.kb` (`enabled`, `demoCatalog`, `userCatalog`) and `kb.extraCatalogs` control this module. Set them in `~/.ai-agents_workbench/config.json` (Tier 2) or in `workspace.local.json` (Tier 3). `modules.kb.enabled: false` disables the `kb` CLI and the `repertory` lookups. Tracked `workspace.json` does not change. See [`modular-architecture-and-config.md`](modular-architecture-and-config.md).
- **Documentation:** [Central Documentation Index](../README.md)
