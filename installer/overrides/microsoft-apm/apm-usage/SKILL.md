---
name: apm-usage
description: Use when the user explicitly asks about Microsoft Agent Package Manager (APM), its packages, policies, or CLI.
license: Apache-2.0
---

Copyright (c) Microsoft Corporation. See [UPSTREAM.md](UPSTREAM.md) for changes.

Use these steps in the project selected for APM. Apply the workspace source
review rules before acquiring third-party packages.

# APM Usage

APM (Agent Package Manager) is the open-source package manager for AI coding
agents. It lets teams install, share, and govern reusable instructions, prompts,
agents, skills, and MCP server configurations across projects.

## APM topics

- Questions about installing or managing AI-agent packages
- Setting up instructions, prompts, agents, skills, or chatmodes
- Configuring MCP or LSP servers through apm.yml
- Authentication for private repos (GitHub, ADO, GHES, Artifactory)
- Policy enforcement or `apm audit`
- Package authoring or publishing
- Compiling agent context (`apm compile`)
- Troubleshooting apm errors

## Key rules

- **Commit these files:** apm.yml, apm.lock.yaml and .gitignore (plus .apm/ if you author primitives). Deployed harness files (.github/, .claude/, .agents/, .mcp.json, AGENTS.md) are optional: any clone rebuilds them from the lockfile; commit them only when something reads the repo without running APM, such as a cloud coding agent
- **Never commit:** apm_modules/ (add to .gitignore)
- **Team sync:** after `git clone`, run `apm install` to restore dependencies
- **Update deps:** `apm update` refreshes to latest refs (`apm install --update` is deprecated)
- **Pin versions:** use tags (`#v1.0.0`) in production, branches for development
- **Prefer ASCII:** keep CLI output and scripts to printable ASCII for portability; package content itself may be UTF-8

## Reference

For detailed guidance, see the following resources:

- [Installation](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/installation.md) -- install and update APM
- [Workflow](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/workflow.md) -- core workflow, apm.yml format, what to commit
- [Commands](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/commands.md) -- full CLI command reference
- [Dependencies](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/dependencies.md) -- all dependency formats, including MCP and LSP servers, and version pinning
- [Authentication](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/authentication.md) -- token setup for private repos
- [Governance](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/governance.md) -- policy engine and audit checks
- [Package Authoring](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/package-authoring.md) -- creating APM packages
- [Troubleshooting](https://github.com/microsoft/apm/blob/641743fbcca5d820c76b140c2317a0970650a1a4/packages/apm-guide/.apm/skills/apm-usage/troubleshooting.md) -- common errors and fixes
