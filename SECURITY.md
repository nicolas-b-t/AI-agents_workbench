# Security Policy

## Supported versions

Security fixes are applied to the latest release on the default branch. Older
versions may not receive fixes.

| Version | Supported |
|---|---|
| 6.x | Yes |
| < 6.0 | No |

## Reporting a vulnerability

Do not open a public issue for a security problem. Use the repository's
**Security → Report a vulnerability** form (GitHub private vulnerability
reporting). If private reporting is unavailable, contact the maintainers through
a private channel listed on the repository profile.

Include the affected version, a minimal reproduction, and the impact. Do not
include real credentials, private catalogs, or personal data in the report.
Use synthetic values in examples.

You can expect an acknowledgement within five business days. We will confirm the
issue, agree on a disclosure timeline, and credit reporters who want credit.

## Scope

The project is a local, zero-dependency CLI. It does not run a network service.
Relevant reports include:

- Path traversal or arbitrary file write in `sync`, `wire`, `scaffold`, `scan`,
  or the bundled MCP servers.
- Secret or private-file leakage from gitignored locations into tracked output.
- Prompt injection that survives the `scan` checks and changes agent behavior.
- Unsafe handling of third-party sources under `sources/` or `overrides/`.

Out of scope: findings that require a compromised machine, modified local
configuration, or a client outside the six documented harnesses.

## Handling private data

`workspace.local.json`, `sources/`, `my-knowledge/catalog.json`,
`my-knowledge/files/`, and `.agents/local-mcp/` are gitignored. Do not commit
private catalogs, tokens, or credentials. If you find a leaked secret in the
repository, report it privately as described above.
