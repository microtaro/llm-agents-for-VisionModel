"""The workers' CLIs (Claude Code, Codex): usable models, the choice of model and effort, and
Codex's arguments for a worker kept running. Written as annotation's agent_app/codex_execution.py;
its one-image runs (codex exec, the worker prompt) are annotation's own and not here.
"""

import json
import os
import re
import shutil
import subprocess
import tomllib
from pathlib import Path
from typing import Literal

from pydantic import Field

from .claude_execution import WORKER_TOOLS
from .config import base_url
from .errors import ApiError, Model
from .model_catalog import (
    API_PRICE_VERSION,
    CLAUDE_MODELS,
    CLAUDE_PRICE_VERSION,
    claude_models,
    codex_models,
)
from .settings import tool_time_limit


class ExecutionSettings(Model):
    """A worker's model, effort and speed as passed to its CLI (annotation's RunSettings,
    without what only an image's run had)."""

    api_price_version: str | None = Field(
        None,
        description="Versioned API-equivalent price table, not subscription billing.",
    )
    model: str | None = Field(None, description="Model passed to the CLI.")
    effort: str | None = Field(None, description="Reasoning effort passed to the CLI.")
    tier: str | None = Field(None, description="Requested service tier.")
    cli_version: str | None = Field(None, description="Installed CLI version.")
    method: str = Field("codex_mcp", description="Codex or Claude Code over MCP.")
    missing_reasons: dict[str, str] = Field(
        default_factory=dict, description="Why a setting is unknown."
    )


class ExecutionModel(Model):
    model: str = Field(description="Model identifier.")
    display_name: str = Field(description="Human-readable model name.")
    efforts: list[str] = Field(description="Supported reasoning efforts.")
    default_effort: str | None = Field(
        None, description="Model-specific default effort."
    )
    speeds: list[dict] = Field(
        default_factory=list,
        description="Faster tiers to choose instead of the standard one: {id, name, description}.",
    )


class ExecutionModels(Model):
    defaults: ExecutionSettings = Field(description="Server defaults.")
    models: list[ExecutionModel] = Field(
        description="Models of the usable CLIs; the first is the default (defaults.model)."
    )
    clis: dict[str, Literal["ok", "missing", "signed_out"]] = Field(
        default_factory=dict,
        description="codex / claude: ok, missing (not installed) or signed_out.",
    )
    unavailable_reason: str | None = Field(
        None, description="Why no model can run, or null."
    )


# An answer's own time limit (app setting) is enforced by its reader; this later backstop
# only fires if that cancellation fails.
BACKSTOP_SECONDS = 10


def execution_settings():
    """Only publish explicit invocation values; never expose the full user config."""
    values = {"api_price_version": API_PRICE_VERSION}
    missing = {}
    path = (
        Path(os.environ.get("CODEX_HOME", str(Path.home() / ".codex"))) / "config.toml"
    )
    try:
        config = tomllib.loads(path.read_text(encoding="utf-8"))
        profile = config.get("profiles", {}).get(config.get("profile"), {})
        for public, key in (
            ("model", "model"),
            ("effort", "model_reasoning_effort"),
            ("tier", "service_tier"),
        ):
            value = profile.get(key, config.get(key))
            if isinstance(value, str) and value:
                values[public] = value
            else:
                missing[public] = (
                    "No explicit value in the invocation configuration; CLI default is unknown"
                )
    except (OSError, ValueError):
        missing.update(
            {
                k: "Invocation configuration could not be read"
                for k in ("model", "effort", "tier")
            }
        )
    try:
        result = subprocess.run(
            [shutil.which("codex") or "codex", "--version"],
            capture_output=True,
            text=True,
            timeout=5,
            check=True,
        )
        version = result.stdout.strip()
        if not re.fullmatch(r"codex-cli [A-Za-z0-9.+_-]+", version):
            raise ValueError("Unrecognized version output")
        values["cli_version"] = version
    except (OSError, ValueError, subprocess.SubprocessError):
        missing["cli_version"] = "Installed CLI version could not be obtained"
    return ExecutionSettings(**values, missing_reasons=missing).model_dump(mode="json")


def cli_status():
    """Which agent CLIs this server can use: missing, incomplete (Codex without its tool host),
    signed_out or ok.

    Codex reports its sign-in state; Claude Code is checked by presence only. An expired
    session can still pass here and is reported by the run (see runs.AUTH_HINTS).
    """
    status = {"claude": "ok" if shutil.which("claude") else "missing"}
    codex = shutil.which("codex")
    if codex is None:
        status["codex"] = "missing"
    elif not tool_host(codex).is_file():
        # Installed without the program its tools run through: its models are not offered.
        status["codex"] = "incomplete"
    else:
        try:
            result = subprocess.run(
                [codex, "login", "status"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
            )
            status["codex"] = "ok" if result.returncode == 0 else "signed_out"
        except (OSError, subprocess.SubprocessError):
            status["codex"] = "signed_out"
    return status


def execution_models():
    """Models of the CLIs that are usable here; the first one is the default."""
    status = cli_status()
    models = []
    if status["claude"] == "ok":
        models.extend(claude_models())
    if status["codex"] == "ok":
        models.extend(codex_models())
    defaults = execution_settings()
    if models:
        defaults.update(model=models[0]["model"], effort=models[0]["default_effort"])
    return ExecutionModels(
        defaults=defaults,
        models=models,
        clis=status,
        unavailable_reason=None
        if models
        else "No usable AI CLI: install and sign in to Codex CLI or Claude Code",
    ).model_dump(mode="json")


def effort_for(model, effort=None, option=None):
    if effort is not None:
        return effort
    if option is None:
        option = model_option(model)
    if option is None:
        return None
    return "medium" if "medium" in option["efforts"] else option["default_effort"]


def catalog_models():
    """Every model of the catalog, whichever CLI is signed in now."""
    return [*claude_models(), *codex_models()]


def model_option(model):
    return next((m for m in catalog_models() if m["model"] == model), None)


def check_choice(option, effort, tier, models):
    if option is None:
        raise ApiError(
            422,
            "invalid_model",
            "Choose one of the available models",
            {"models": models},
        )
    if tier is not None and tier not in [s["id"] for s in option.get("speeds", [])]:
        raise ApiError(422, "invalid_tier", "Choose a speed the selected model offers")
    if effort not in option["efforts"]:
        raise ApiError(
            422, "invalid_effort", "Choose an effort the selected model supports"
        )


def selected_execution_settings(model=None, effort=None, tier=None):
    catalog = execution_models()
    if not catalog["models"]:
        raise ApiError(
            422,
            "no_ai_cli",
            "No usable AI CLI: install and sign in to Codex CLI or Claude Code",
            {"clis": catalog["clis"]},
        )
    settings = catalog["defaults"]
    selected_model = model if model is not None else catalog["models"][0]["model"]
    option = next((m for m in catalog["models"] if m["model"] == selected_model), None)
    selected_effort = effort_for(selected_model, effort, option)
    check_choice(option, selected_effort, tier, [m["model"] for m in catalog["models"]])
    settings.update(model=selected_model, effort=selected_effort)
    if tier is not None:
        settings.update(tier=tier)
        settings["missing_reasons"].pop("tier", None)
    if selected_model in CLAUDE_MODELS:
        settings.update(
            tier=tier or "standard",
            method="claude_code_mcp",
            api_price_version=CLAUDE_PRICE_VERSION,
        )
        settings["missing_reasons"].pop("tier", None)
        try:
            version = subprocess.run(
                [shutil.which("claude"), "--version"],
                capture_output=True,
                text=True,
                timeout=5,
                check=True,
            )
            settings["cli_version"] = version.stdout.strip()
            settings["missing_reasons"].pop("cli_version", None)
        except (OSError, subprocess.SubprocessError):
            settings["cli_version"] = None
            settings["missing_reasons"]["cli_version"] = (
                "Claude Code version unavailable"
            )
    for key in ("model", "effort"):
        settings["missing_reasons"].pop(key, None)
    return settings


TOOL_HOST = "codex-code-mode-host"


def tool_host(executable):
    """Where Codex looks for its tool host: beside the codex it runs (its link followed)."""
    return Path(os.path.realpath(executable)).parent / TOOL_HOST


def codex_executable():
    executable = shutil.which("codex")
    if executable is None:
        raise RuntimeError(
            "Codex CLI was not found; start the server on a host where it is signed in."
        )
    if not tool_host(executable).is_file():
        raise ApiError(
            503,
            "codex_tools_missing",
            f"Codex's tool host {TOOL_HOST} is not beside {os.path.realpath(executable)}:"
            " the worker's tools cannot start. Install Codex whole (its release has codex,"
            f" {TOOL_HOST} and codex-exec-server)",
        )
    return executable


def codex_flags(
    *,
    settings=None,
    tools=None,
    headers=None,
    mcp=True,
):
    """What Codex may do for a worker kept running (codex app-server, residents.py): its tools
    and headers. mcp=False: no tools at all."""
    argv = ["-c", 'approval_policy="never"']
    for feature in (
        "shell_tool",
        "unified_exec",
        "apps",
        "plugins",
        "hooks",
        "browser_use",
        "browser_use_external",
        "computer_use",
        "multi_agent",
        "multi_agent_v2",
        "memories",
        "code_mode",
        "image_generation",
        "view_image",
        "goals",
        "skill_search",
        "unbounded_connection_retries",
    ):
        argv.extend(["--disable", feature])
    argv.extend(["-c", 'web_search="disabled"'])
    for public, key in (
        ("model", "model"),
        ("effort", "model_reasoning_effort"),
        ("tier", "service_tier"),
    ):
        if settings and settings.get(public) is not None:
            argv.extend(["-c", key + "=" + json.dumps(settings[public])])
    config = (
        Path(os.environ.get("CODEX_HOME", str(Path.home() / ".codex"))) / "config.toml"
    )
    if config.exists():
        for name in tomllib.loads(config.read_text(encoding="utf-8")).get(
            "mcp_servers", {}
        ):
            if not re.fullmatch(r"[A-Za-z0-9_-]+", name):
                raise ValueError(
                    "Codex is not started: an MCP server name cannot be disabled safely."
                )
            argv.extend(["-c", f"mcp_servers.{name}.enabled=false"])
    argv.extend(["--enable", "code_mode_host"])
    allowed = list(tools or WORKER_TOOLS)
    settings = {
        "mcp_servers.modelloop_execution.url": base_url() + "/mcp",
        "mcp_servers.modelloop_execution.enabled": True,
        "mcp_servers.modelloop_execution.required": True,
        "mcp_servers.modelloop_execution.startup_timeout_sec": 10,
        # Wait past the server's own tool limit so its timeout error reaches the agent.
        "mcp_servers.modelloop_execution.tool_timeout_sec": tool_time_limit(
            settings or {}
        )
        + 5,
        "mcp_servers.modelloop_execution.default_tools_approval_mode": "approve",
        "mcp_servers.modelloop_execution.enabled_tools": allowed,
        "mcp_servers.modelloop_execution.http_headers": headers or {},
        "project_doc_max_bytes": 0,
    }
    if not mcp:
        settings = {"project_doc_max_bytes": 0}
    for key, value in settings.items():
        # TOML inline tables use equals rather than JSON's colon.
        toml = (
            (
                "{"
                + ",".join(
                    json.dumps(k) + "=" + json.dumps(v) for k, v in value.items()
                )
                + "}"
            )
            if isinstance(value, dict)
            else json.dumps(value)
        )
        argv.extend(["-c", key + "=" + toml])
    return argv
