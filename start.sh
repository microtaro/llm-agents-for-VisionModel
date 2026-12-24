#!/bin/sh
set -eu
cd -- "$(dirname -- "$0")"
if [ "$(uname -s)" != Linux ]; then
  echo "Use start.sh on Linux. On Windows, run start.cmd in PowerShell." >&2
  exit 1
fi
for tool in uv bwrap; do
  if ! command -v "$tool" >/dev/null; then
    echo "Missing $tool. See README.md or README.ja.md." >&2
    exit 1
  fi
done
unset VIRTUAL_ENV UV_PROJECT_ENVIRONMENT PYTHONPATH PYTHONHOME MODELLOOP_VAR PORT
uv sync --project backend --locked --no-dev
exec backend/.venv/bin/python -I -m modelloop
