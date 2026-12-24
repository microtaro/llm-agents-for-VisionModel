"""Desktop preview. All data lives under the installation directory."""

import tomllib
from pathlib import Path

PACKAGE = Path(__file__).resolve().parent
BACKEND = PACKAGE.parent
REPO = BACKEND.parent
APP = REPO
UI_DIST = REPO / "frontend" / "dist"
VAR = REPO / "var"
VERSION = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))[
    "project"
]["version"]
INSIDE = "http://127.0.0.1"


def server_port():
    return 3116


def base_url():
    return f"{INSIDE}:{server_port()}"
