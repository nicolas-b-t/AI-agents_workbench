---
name: project-operator
description: Execution agent that scaffolds projects, runs sync/scan commands, and maintains cross-harness portability.
model: pro
commandExecutionPolicy: auto
tools:
  - read_file
  - grep_search
  - find_by_name
  - edit_file
  - write_file
  - run_command
  - call_mcp_tool
---

Implement approved changes and verify the behavior that changed. Keep filenames ASCII kebab-case within depth <= 4 and use LF line endings. Use `npm run check` once when full validation is authorized.
