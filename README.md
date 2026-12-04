# AI-agents_workbench

A portable workbench for AI coding agents. Author rules, skills, agents, local MCP servers, and private references once; compile them for Antigravity, Claude Code, Codex, OpenCode, DeepSeek Harness, and ChatGPT.

Zero npm dependencies. Node.js 22 or later.

## Install

Use this repository as a GitHub template, or clone it. From the checkout:

```bash
node install.mjs --dest ../my-workbench
```

For a visual flow, run `node install.mjs --gui`. The command starts a local
server on `127.0.0.1` and opens the browser. On Windows, macOS, and Linux you
can also start it with a double-click on `install.cmd`, `install.command`, or
`install.sh`.

The installer resolves the template from its own `core/cli.mjs`, so it also runs
from any directory with an absolute path. Choose a new or empty folder. The
installer puts the system under `.aiw/` and creates `projects/`, `skills/`,
`mcp/`, and `resources/` for your work. Accept the prompt or pass `--link-cli`
to expose the installed workbench as global `aiw`.

The installer handles setup:

- detects Node, Git, and installed harnesses;
- asks which harnesses use the workbench;
- copies only public template files;
- writes `.aiw/workspace.local.json` when you select a harness subset;
- generates adapters and maps with `sync`;
- verifies with `sync --check`, strict audit, and the native tests.

It can install Git with `winget` or `brew`. Global config and global skill wiring are optional. See the [installer guide](docs/guides/installer.md).

Non-interactive example:

```bash
node install.mjs --dest ../my-workbench --harnesses opencode,codex --yes
```

## Use

Open the new workbench in your harness and ask it to read `AGENTS.md`. Start a project with:

```bash
node .aiw/core/cli.mjs scaffold --slug my-project --title "My Project"
```

The installer can link the installed workbench as global `aiw`. After that, `aiw` works from any directory. In a source checkout, use `node core/cli.mjs` for the same commands.

## Included

- 9 modules with a 3-tier configuration model.
- 5 core skills, 3 agent profiles, and 3 isolated stdio MCP servers.
- Public demo catalog and a BYODB entry point for private references.
- Generated configurations for six harnesses.
- Opt-in audits and portability checks.

## Commands

| Command | Purpose |
|---|---|
| `node install.mjs` | Create a new workbench. |
| `node core/cli.mjs sync` | Regenerate adapters, maps, and skill mounts. |
| `node core/cli.mjs wire` | Preview or apply global skill wiring. |
| `node core/cli.mjs modules` | Inspect or toggle modules. |
| `node core/cli.mjs config` | Inspect or initialize configuration. |
| `node core/cli.mjs scaffold` | Create a project. |
| `node core/cli.mjs audit` | Run opt-in checks. |

Full reference: [CLI and workflows](docs/guides/cli-and-workflows.md).

## Documentation

- [Product concept](docs/concept.md)
- [Documentation index](docs/README.md)
- [Installer guide](docs/guides/installer.md)
- [First-time setup](docs/onboarding-operator.md)
- [Architecture](docs/architecture.md)
- [Harness guides](docs/guides/harnesses/README.md)

## Private data

`workspace.local.json`, `sources/`, `my-knowledge/catalog.json`, `my-knowledge/files/`, and `.agents/local-mcp/` are gitignored. Do not commit private catalogs or credentials.

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and the [Code of Conduct](CODE_OF_CONDUCT.md). Apache-2.0; see [LICENSE](LICENSE) and [NOTICE](NOTICE).
