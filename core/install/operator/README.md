# Your workbench

Open this folder in your AI coding client. Try “Create a project called My Project” or “Apply my new skills and MCP registrations.” The client can use the workbench commands for these tasks.

| Folder | What to put there |
|---|---|
| `projects/` | Your project folders. |
| `skills/` | Your skills, one folder per skill. Put the name and description at the top of `SKILL.md`, as in the [bundled example](.aiw/skills/project-initiation/SKILL.md). |
| `mcp/` | Copy `servers.example.json` to `servers.json` and enter your server details. Enable each server in your client when you need it. |
| `resources/repos/` | Clone a repository here or download and extract it into its own folder. |
| `resources/overrides/` | Adapted copies of third-party resources, with an `UPSTREAM.md` file for each copy. |
| `resources/knowledge/` | Your reference files. To make them searchable, copy `catalog.example.json` to `catalog.json` and add entries. Paths are relative to the catalog. |

Run `node .aiw/core/cli.mjs sync` from this folder to apply changes. It checks repositories and makes approved skills available to the selected clients. Run `node .aiw/core/cli.mjs scan` to review the repository checks. Use `aiw` in place of `node .aiw/core/cli.mjs` if you linked the global command during installation.

For MCP setup, use the configuration for your client in `.aiw/runtime/local-mcp/` after sync. Keep your server credentials private.

See the [installer guide](.aiw/docs/guides/installer.md) if you are copying files from an older workspace.
