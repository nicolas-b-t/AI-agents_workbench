#!/bin/sh
# Double-click launcher for the visual installer on macOS.
launcher_dir=$(CDPATH= cd -P "$(dirname "$0")" && pwd) || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required."
  echo "Install Node.js from https://nodejs.org and try again."
  read -r _
  exit 1
fi

node "$launcher_dir/install.mjs" --gui "$@"
