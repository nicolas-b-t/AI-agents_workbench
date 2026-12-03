# External Sources Quarantine (`sources/` — Manual Pulls Only)

Clone or update third-party skill/agent repositories manually inside gitignored `sources/<repo-name>/`:

```bash
git clone <url> sources/<repo-name>
git -C sources/<repo-name> pull --ff-only
```

Then validate and install the update:

```bash
node core/cli.mjs sync
```

Run `node core/cli.mjs scan` to diagnose sources before installing them.

Rules:
- Never edit or truncate files inside `sources/` in place.
- To customize an upstream skill or agent, copy it into `overrides/<repo-name>/<item>/` with an `UPSTREAM.md` provenance file.
- Collisions with first-party core skills/agents fail closed.
