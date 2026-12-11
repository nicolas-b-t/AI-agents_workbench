# Projects

This folder holds project workspaces created with the scaffold command. Each
subfolder is one project. Project files stay local and are not tracked.

## Create a project

Run this command from the workbench root:

```bash
node core/cli.mjs scaffold --slug my-project --title "My Project" --profile standard
```

The command creates `projects/my-project/` with the standard structure. Use the
`--brief <path>` flag to record a confirmed brief in the initiation plan.

## Copy the template

To start from the template without the CLI, copy `_template/` to a new folder
and replace the `PROJECT` placeholders:

```bash
cp -r projects/_template projects/my-project
```

On Windows PowerShell, use:

```powershell
Copy-Item -Recurse projects/_template projects/my-project
```

## Layout

| Path | Purpose |
|---|---|
| `_template/` | Tracked project template with the baseline files. |
| `<slug>/` | One local project. Git ignores this folder. |
| `README.md` | This file. |

## Rules

- Keep one project per folder.
- Do not commit private data.
- Run audits only on request.

> Documentation index: [Central documentation index](../docs/README.md)
