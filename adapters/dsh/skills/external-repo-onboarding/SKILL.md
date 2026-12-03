---
name: external-repo-onboarding
description: Onboard manually cloned third-party skill repositories under sources/ with quarantine scan and copy-before-modify rules.
---

# External Repository Onboarding (Manual Pull Only)

Operators clone and update third-party repositories manually into gitignored `sources/<repo>/`.

## Procedure
1. Operator manually clones or pulls upstream:
   ```bash
   git clone <url> sources/<repo-name>
   git -C sources/<repo-name> pull --ff-only
   ```
2. Validate and install the updated skills:
   ```bash
   node core/cli.mjs sync
   ```
   Run `node core/cli.mjs scan` separately to inspect validation issues.
3. To customize an upstream item, copy it to `overrides/<repo-name>/<item>/` with an `UPSTREAM.md` attribution file.
4. Consult `references/trusted-registries.md` for vetted upstream directories.

## DeepSeek Harness Preset
Invoke enabled Cordis MCP plugins only when requested by operator.
