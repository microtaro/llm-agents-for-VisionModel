"""App-wide settings a person can see and change: the workers' model, the line of work's slots,
the limits of a worker's answer and the yen rate. Written as annotation's agent_app/settings.py;
its settings of one image's run are annotation's own and not here.
"""

import json
from dataclasses import dataclass

from fastapi import APIRouter, Request
from pydantic import Field, StrictFloat, StrictInt

from . import system
from .actors import who_of
from .db import now
from .errors import ApiError, Model
from .screen_words import screen


@dataclass(frozen=True)
class Item:
    """One setting: its default and range (none for a text). What it does (what it changes,
    when it applies, what raising or lowering it gains and costs) is the screen's dictionary's
    settings.<key>.tip, the one place the screen and the workers read (definition 71, 72)."""

    default: object
    low: object
    high: object


ITEMS = {
    # One turn of a worker's CLI, its answer (annotation's name: there a turn was one image's).
    "target_timeout_seconds": Item(600, 60, 3600),
    "mcp_tool_timeout_seconds": Item(40, 10, 600),
    "usd_to_jpy": Item(160, 1, 1000),
    # A failure the provider says is passing (busy, rate limit, connection) is tried again
    # this many times, waiting between tries.
    "retry_count": Item(2, 0, 5),
    "retry_wait_seconds": Item(30, 5, 600),
    # The line of work (definition 9): at most this many training runs and workers' answers at
    # once, across every experiment; free memory decides too. One training run at a time on this
    # machine (CPU only); more where a GPU is. A CLI that writes nothing for stall_seconds is
    # stopped.
    "run_slots": Item(1, 1, 8),
    # One training run in the box: how long it may take (its program; the evaluation and the
    # checkpoints' predictions have their own limits, runner.py) and the threads it uses.
    "run_seconds": Item(600, 30, 86400),
    "run_threads": Item(8, 1, 64),
    "chat_slots": Item(6, 1, 8),
    "stall_seconds": Item(180, 30, 600),
    "agent_model": Item("claude-opus-5-5", None, None),
    "agent_effort": Item("medium", None, None),
}


# A model's effort, shown and read with its model (the screen's groups name the model only).
EFFORTS = {"agent_model": "agent_effort"}

# The settings screen's groups, in order, and each group's settings in order: what is changed
# most first. A model stands for its effort too. Every setting is in one group.
GROUPS = [
    ["models", ["agent_model"]],
    ["cost", ["usd_to_jpy"]],
    ["slots", ["run_slots", "chat_slots"]],
    ["training", ["run_seconds", "run_threads"]],
    [
        "stop",
        [
            "target_timeout_seconds",
            "mcp_tool_timeout_seconds",
            "stall_seconds",
            "retry_count",
            "retry_wait_seconds",
        ],
    ],
]


def _says(key):
    """A setting's description for the API: what it does (the dictionary's, in English), and
    its range."""
    item = ITEMS[key]
    does = screen(f"settings.{key}.tip")["en"]
    span = f" ({item.low}-{item.high})" if item.low is not None else ""
    return (does + span) if does else None


class SettingsInput(Model):
    target_timeout_seconds: StrictInt | None = Field(
        None, description=_says("target_timeout_seconds")
    )
    mcp_tool_timeout_seconds: StrictInt | None = Field(
        None, description=_says("mcp_tool_timeout_seconds")
    )
    usd_to_jpy: StrictInt | StrictFloat | None = Field(
        None, description=_says("usd_to_jpy")
    )
    retry_count: StrictInt | None = Field(None, description=_says("retry_count"))
    retry_wait_seconds: StrictInt | None = Field(
        None, description=_says("retry_wait_seconds")
    )
    run_slots: StrictInt | None = Field(None, description=_says("run_slots"))
    run_seconds: StrictInt | None = Field(None, description=_says("run_seconds"))
    run_threads: StrictInt | None = Field(None, description=_says("run_threads"))
    chat_slots: StrictInt | None = Field(None, description=_says("chat_slots"))
    stall_seconds: StrictInt | None = Field(None, description=_says("stall_seconds"))
    agent_model: str | None = Field(
        None, min_length=1, max_length=80, description=_says("agent_model")
    )
    agent_effort: str | None = Field(
        None, min_length=1, max_length=20, description=_says("agent_effort")
    )


def _last_writes(db):
    """Each setting's last write (key: the row), the settings' own history being only added to."""
    return {
        r["key"]: r
        for r in db.execute(
            "SELECT * FROM settings_writes WHERE id IN"
            " (SELECT MAX(id) FROM settings_writes GROUP BY key)"
        )
    }


def read_settings(db):
    stored = {k: json.loads(r["after_json"]) for k, r in _last_writes(db).items()}
    values = {key: stored.get(key, item.default) for key, item in ITEMS.items()}
    # A value saved before its range narrowed reads inside it.
    for key, item in ITEMS.items():
        if item.low is not None and isinstance(values[key], int | float):
            values[key] = min(max(values[key], item.low), item.high)
    return values


def ranges():
    """The allowed range of each number, for the settings screen."""
    return {k: [i.low, i.high] for k, i in ITEMS.items() if i.low is not None}


def tool_time_limit(settings):
    """Seconds one MCP tool call may take, from app or run settings."""
    return (
        settings.get("mcp_tool_timeout_seconds")
        or ITEMS["mcp_tool_timeout_seconds"].default
    )


# Models that only judge (one quick call): never the workers' answers with tools.
LIGHT_ONLY = ("claude-haiku-5-5",)


def write_settings(db, body: SettingsInput, by):
    changes = body.model_dump(exclude_none=True)
    for key in ("agent_model",):
        if changes.get(key) in LIGHT_ONLY:
            raise ApiError(
                422,
                "light_model",
                "This model only judges quickly; choose another here",
                {"key": key},
            )
    for key, value in changes.items():
        low, high = ITEMS[key].low, ITEMS[key].high
        if low is not None and not low <= value <= high:
            raise ApiError(
                422,
                "invalid_setting",
                f"{key} must be between {low} and {high}",
                {"key": key, "minimum": low, "maximum": high},
            )
    with db.transaction():
        before = read_settings(db)
        for key, value in changes.items():
            if value == before[key]:
                continue
            db.execute(
                "INSERT INTO settings_writes(key, before_json, after_json, written_by,"
                " written_at) VALUES(?,?,?,?,?)",
                (key, json.dumps(before[key]), json.dumps(value), by, now()),
            )
    return read_settings(db)


def settings_history(db, key=None):
    """The settings' changes, the newest first: each one's key, the values before and after, who
    and when."""
    rows = db.execute(
        "SELECT * FROM settings_writes"
        + (" WHERE key=?" if key else "")
        + " ORDER BY id DESC",
        (key,) if key else (),
    )
    return [
        {
            "key": r["key"],
            "before": json.loads(r["before_json"]),
            "after": json.loads(r["after_json"]),
            "by": r["written_by"],
            "at": r["written_at"],
        }
        for r in rows
    ]


def explained(db, group=None):
    """The settings as a worker reads and the right shows them, read only (changed only on the
    settings screen): each one's group, its words on the screen, value (a model with its
    effort), default, range and what it does; then this machine's facts (group machine). What
    each does is the screen's dictionary's."""
    values = read_settings(db)
    rows = []
    for name, keys in GROUPS:
        for key in keys:
            item = ITEMS[key]
            effort = EFFORTS.get(key)
            rows.append(
                {
                    "key": key,
                    "group": name,
                    "screen": screen(f"settings.{key}"),
                    "group_screen": screen(f"settings.group.{name}"),
                    "value": values[key],
                    **({"effort": values[effort]} if effort else {}),
                    "default": item.default,
                    **(
                        {"range": [item.low, item.high]} if item.low is not None else {}
                    ),
                    "does": _does(f"settings.{key}"),
                }
            )
    rows += [
        {
            "key": key,
            "group": "machine",
            "value": value,
            "does": _does(f"objects.settings.{key}"),
        }
        for key, value in {**machine(), "storage": db.storage()}.items()
    ]
    return [r for r in rows if group is None or r["group"] == group]


def machine():
    """This machine's facts the settings screen and the workers read: the software's version and
    the memory free now, what the jobs' line holds work back by (jobs.memory_needed)."""
    from .config import VERSION
    from .system import free_mb

    return {"version": VERSION, "free_memory_mb": free_mb()}


def _does(key):
    """What a setting does, in the screen's words in each language: its tip, with its note when
    it has one (the dictionary, the one place)."""
    tip, note = screen(f"{key}.tip"), screen(f"{key}.note")
    return {
        lang: " ".join(part for part in (tip[lang], note[lang]) if part) for lang in tip
    }


router = APIRouter(prefix="/v1")


def _settings_view(current):
    """The settings and what the screen shows with them: each number's range, the groups they
    are shown in and this machine's facts."""
    return {
        **current,
        "ranges": ranges(),
        "groups": GROUPS,
        "machine": {**machine(), "model_execution": system.MODEL_EXECUTION},
    }


@router.get("/settings")
def get_settings(request: Request):
    return _settings_view(read_settings(request.app.state.db))


@router.get("/storage")
def get_storage(request: Request):
    """The database's size, for the settings."""
    return request.app.state.db.storage()


@router.get("/agent-models")
async def agent_models():
    """The models a worker's CLI can use on this machine, with their efforts (the settings'
    chooser of the workers' model)."""
    from fastapi.concurrency import run_in_threadpool

    from .codex_execution import execution_models

    return await run_in_threadpool(execution_models)


@router.put("/settings")
def put_settings(request: Request, body: SettingsInput):
    return _settings_view(write_settings(request.app.state.db, body, who_of(request)))
