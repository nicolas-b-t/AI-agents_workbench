# Compatibility Overrides (`overrides/` — Copy-Before-Modify)

Reuse an approved resource when it meets the task requirements. Get explicit operator approval before you create a skill or subagent. This includes a variant that the workspace will expose as a new resource. State the gap, the proposed resource, and its destination when you ask for approval. Store approved first-party resources for this workspace in `skills/` or `agents/`.

Treat third-party clones as read-only sources during local work. The operator updates the originals through the [manual source workflow](../sources/README.md). For a sync or compatibility change, make an independent copy in `overrides/<repo>/<item>/` and edit that copy. In `UPSTREAM.md`, record the repository, source path, commit or version, license, and changes. Keep the applicable license and notices with the copy.

## Workspace Skills

| Skill | Use | Origin and license |
|---|---|---|
| `apm-usage` | Work with APM packages, lockfiles, and policy in a project that uses APM. | [Microsoft APM, Apache-2.0](microsoft-apm/apm-usage/UPSTREAM.md) |
| `rulesync` | Inspect, import, and preview agent configuration in a project that uses Rulesync. | [Rulesync, MIT](rulesync/rulesync/UPSTREAM.md) |

The workspace `sync` command projects these skills through the existing external
source validation. The skills provide instructions. Install a tool separately
when a project needs its CLI.

## Other Upstream Projects

| Project | Feature to evaluate | License |
|---|---|---|
| Vercel `skills` | Pin a skill revision and verify its contents on restore. | [MIT for the CLI](https://github.com/vercel-labs/skills/blob/48b26c69ffee94fe2208b77230204f5200d76a80/LICENSE). A catalog entry follows its own source license. |
| Tencent TeamAI | Share team rules and skills from Git. Evaluate the session-based update model against this workspace's manual source updates. | [MIT](https://github.com/Tencent/teamai-cli/blob/4c527f288e772c164195c8a01a6d5aa8527cccf1/LICENSE) |
| Ruler | Compare generated files for clients supported by the workspace. | [MIT](https://github.com/intellectronica/ruler/blob/main/LICENSE) |
