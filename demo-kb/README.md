# Public Demo Knowledge Base (`demo-kb/`)

The [demo catalog](catalog.json) indexes ten public standards, guides, and templates. Use it to practice searching catalog metadata and reading bounded excerpts. See the [source and license notices](NOTICE.md) for attribution and licenses. The bundled files are excerpts; some upstream companion links point to files that are not bundled.

## Bundled References (`DEMO-001` – `DEMO-010`)

Entries marked **Large (`> 30 KB`)** trigger the Large-File Read Guard: query metadata first and read bounded byte excerpts instead of opening the full file.

| ID | Title | Category | Size (bytes) | License |
|---|---|---|---|---|
| `DEMO-001` | Agent Skills Specification | `agents-and-skills` | `7,166` | `CC-BY-4.0` |
| `DEMO-002` | Model Context Protocol (MCP) Architecture | `protocols` | `5,747` | `Apache-2.0` |
| `DEMO-003` | MADR Architectural Decision Record Template 4.0.0 | `architecture-governance` | `3,316` | `MIT / CC0-1.0` |
| `DEMO-004` | Semantic Versioning 2.0.0 | `release-engineering` | `17,474` | `CC-BY-3.0` |
| `DEMO-005` | NIST SP 800-218 SSDF v1.1 OSCAL Catalog | `security-standards` | `253,884` **Large (`> 30 KB`)** | `US Public Domain / CC0-1.0` |
| `DEMO-006` | Conventional Commits 1.0.0 | `release-engineering` | `10,374` | `CC-BY-3.0` |
| `DEMO-007` | The Good Docs Project Style Guide Framework | `documentation` | `9,500` | `0BSD` |
| `DEMO-008` | NIST Cybersecurity Framework (CSF) 2.0 Core OSCAL Catalog | `security-standards` | `341,930` **Large (`> 30 KB`)** | `US Public Domain / CC0-1.0` |
| `DEMO-009` | Google Engineering Practices: What to Look For in a Code Review | `code-review` | `11,330` | `CC-BY-3.0` |
| `DEMO-010` | NIST AI Risk Management Framework (AI RMF) 1.0 Playbook | `ai-governance` | `413,721` **Large (`> 30 KB`)** | `US Public Domain` |

## Lab Exercises

Run these commands from the workspace root (`package.json` name `ai-agents_workbench`).

### Exercise 1: Explore Categories and Entries
List available categories and all entries in `demo-kb`:

```bash
node core/cli.mjs kb categories
node core/cli.mjs kb list --source demo-kb
```

### Exercise 2: Search Metadata in English and Portuguese
Search across titles, categories, tags, and summaries, or filter by category:

```bash
node core/cli.mjs kb search "SSDF" --limit 5 --source demo-kb
node core/cli.mjs kb search "revisao codigo" --limit 1 --source demo-kb
node core/cli.mjs kb search "adr" --category architecture-governance --source demo-kb
```

`SSDF` returns `DEMO-005`, `revisao codigo` matches the Portuguese tags on `DEMO-009`, and the category-filtered `adr` search returns `DEMO-003`.

### Exercise 3: Practice Bounded Reads & Pagination on `> 30 KB` Files
Read small byte slices from large OSCAL/JSON references and advance with `--offset`:

```bash
node core/cli.mjs kb read DEMO-005 --max-bytes 512
node core/cli.mjs kb read DEMO-005 --max-bytes 512 --offset 512
node core/cli.mjs kb read DEMO-010 --max-bytes 1024
```

Each response reports `returnedBytes` and `truncated: true` when more content remains (`--max-bytes` is capped at `16384`).

### Exercise 4: MCP Equivalent & Setting Up Your Own Catalog
Clients with the `repertory` MCP server enabled can run the same workflow using `repertory_list_categories`, `repertory_search`, and `repertory_read_excerpt`.

Ready to index your own local or external files without copying private catalogs? Continue with the [Knowledge Base & BYODB guide](../docs/guides/knowledge-base-and-byodb.md).
