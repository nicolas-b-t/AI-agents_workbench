#!/bin/sh
# Launcher for the visual installer on Linux.
launcher_dir=$(CDPATH= cd -P "$(dirname "$0")" && pwd) || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required."
  echo "Install Node.js from https://nodejs.org and try again."
  exit 1
fi

exec node "$launcher_dir/install.mjs" --gui "$@"
