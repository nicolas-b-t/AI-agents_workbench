# Third-Party Sources, Quarantine & Security Scanning

`agent-workspace-arch` never runs automated network clones, background registries, or auto-update wrappers. External skills and agents enter through a manual quarantine and fail-closed verification flow.

## 1. Manual Pull Into `sources/`

Clone or update external repositories manually inside gitignored `sources/<repo-name>/`:

```bash
git clone <repo-url> sources/<repo-name>
git -C sources/<repo-name> pull --ff-only
```

Never edit or truncate files directly inside `sources/`.

## 2. Scan Before or During Sync

Run diagnostics independently with `scan`, or validate and install in one step with `sync`:

```bash
node core/cli.mjs scan
node core/cli.mjs sync
```

`core/sources/loader.mjs` and `core/security/scanner.mjs` enforce four checks:

| Check | What Fails `scan` / `sync` |
|---|---|
| `SEC-001` | Hardcoded secret, password, or token literal patterns. |
| `SEC-002` | Embedded PEM private key blocks. |
| `SEC-003` | Suspicious hidden prompt-injection or shell-execution payloads inside HTML comments. |
| Symlink & Path Containment | Symlinks inside `sources/` escaping the repository root or traversal paths. |
| Core & Cross-Repo Collisions | Any external skill/agent sharing a slug with a first-party core skill/agent, or colliding across two external repos (fail-closed). |

Additional advisory static checks (`RISK-001` dynamic execution, `RISK-002` DOM HTML injection, `RISK-003` unencrypted non-local HTTP URLs) are also available via `mcp/sec-scanner` (`sec_scan_static_risks`).

## 3. Staged Validation on `sync`

During `sync`, external skills are copied into an isolated staging check and re-verified before installation:
- If an external update fails `scan` or changes mid-projection, `sync` rejects the update cleanly.
- Any previously approved external skill copy already installed remains intact until a valid update succeeds.
- Managed skill projections are tracked per skill in `.awa-managed-skills.json`, keeping local user skills in `.agents/skills/` safe.

## 4. Copy-Before-Modify (`overrides/` + `UPSTREAM.md`)

When an external skill needs compatibility edits (for example, frontmatter adjustments or tool-name notes), follow `ORG-016`:

1. Copy the item from `sources/<repo>/<skill>/` to `overrides/<repo>/<skill>/`.
2. Leave the original file in `sources/` untouched.
3. Add an `UPSTREAM.md` file inside `overrides/<repo>/<skill>/` documenting:
   - Upstream repository URL and original relative path
   - Upstream commit hash, tag, or version
   - License identifier
   - Summary of local modifications

`scan` and `sync` validate that every item under `overrides/` includes `UPSTREAM.md` and passes security scans before projecting the override.

## Module Control

- **Module:** Controlled by `modules.repositories` (`enabled`, `include`, `exclude` by repo folder name) in `~/.agent-workspace-arch/config.json` (Tier 2) or `workspace.local.json` (Tier 3). When `enabled: false`, `scan` skips external repositories (`skipped: true`) and `sync` projects zero external skills (see [`modular-architecture-and-config.md`](modular-architecture-and-config.md)).
- **Documentation:** [Central Documentation Index](../README.md)
