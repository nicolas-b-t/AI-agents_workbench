# First-Time Local Setup

## Create a New Workspace

To create a separate workspace from a template checkout, run the guided installer:

```bash
node install.mjs --dest <new-folder>
```

For a visual flow, run `node install.mjs --gui`. It opens a local page with the
same steps. Double-click `install.cmd` (Windows), `install.command` (macOS), or
`install.sh` (Linux) for the same result.

Choose an empty folder. The installer puts the system under `.aiw/`, runs
`sync`, and verifies the result. Open the installed folder and read its
`README.md` for the project, skill, MCP, and resource folders. See the
[installer guide](guides/installer.md) for flags and instructions for copying
files from an older workspace.

The rest of this page covers an existing checkout.

## Set Up an Existing Checkout

1. Open the folder whose `package.json` names `ai-agents_workbench`.
2. Run `node --version`. If Node is missing or its major version is below 22, install or select Node.js 22 or later. Reopen the terminal and check the version again.
3. Run this command from the project root:

   ```bash
   node core/cli.mjs sync
   ```

After a successful `sync`, the local skills appear in `.agents/skills/`. The command also generates the client configurations in `adapters/` and the XML maps in `maps/`. The setup uses Node and the bundled demo catalog. It requires no package installation or account setup. Use the [advanced setup guide](advanced-setup.md) for optional integration and the [harness guides](guides/harnesses/README.md) for client readiness.

## Work With an Agent

Open this folder in your agent and ask it for first-time local setup. If your client needs an explicit reference to the root instructions, use this prompt:

> Read the `AGENTS.md` file in the project root. Guide me through first-time local setup of this workspace. Check the Node version and show me the setup command. Wait for my request before running it.

The agent distinguishes workspace setup from the creation of a separate project. Readiness depends on a successful `sync` after you ask for the setup.

## Optional Demo

Use the [public catalog exercise](https://github.com/nicolas-b-t/AI_agents_workspace/blob/v6.9.0/installer/demo-kb/README.md) to find a reference by topic and read a bounded excerpt with the CLI.

## If Setup Stops

- If Node is unavailable, install or select Node 22 or later, reopen the terminal, then retry the version check.
- If the CLI file is missing, open the project root and retry.
- If `sync` fails, resolve the reported issue, then rerun it. See [advanced setup and maintenance](advanced-setup.md) for source diagnostics, local conflicts, and optional integrations.

## Next Steps

- Optionally, initialize your global user config (`~/.ai-agents_workbench/config.json`) with `node core/cli.mjs config init --global`. Then run `node core/cli.mjs modules list` to see the active modules.
- Browse the [Central Documentation Index](README.md) or the [educational guides](guides/README.md). The tutorials cover project scaffolding, CLI workflows, BYODB catalogs, MCP servers, third-party quarantine, and auditing.
