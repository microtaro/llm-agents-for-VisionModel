import gzip
import hashlib
import json
import zlib
from pathlib import Path

from .config import VAR
from .db import now

FOLDER = "agent_calls"


def _folder(experiment_id):
    return Path(VAR) / FOLDER / (experiment_id or "library")


def keep(db, caller, job_id, tool, arguments, given, sheets, took_ms):
    """One tool call kept: who asked (the worker, its experiment, chat and the answer's job),
    the tool and its arguments as given, whether it went, what it was given back (the envelope
    the worker read, gzipped) and a look's sheets (PNG). The call's id."""
    given_bytes = json.dumps(given, ensure_ascii=False).encode()
    with db.transaction():
        db.execute(
            "INSERT INTO agent_calls(experiment_id, agent, chat_id, job_id, tool,"
            " arguments_json, ok, error_code, given_bytes, given_sha256, sheets, took_ms,"
            " called_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                caller.experiment_id,
                caller.agent,
                caller.chat_id,
                job_id,
                tool,
                json.dumps(arguments or {}, ensure_ascii=False),
                int(bool(given.get("ok"))),
                (given.get("error") or {}).get("code"),
                len(given_bytes),
                hashlib.sha256(given_bytes).hexdigest(),
                len(sheets),
                round(took_ms, 1),
                now(),
            ),
        )
        call_id = db.one("SELECT last_insert_rowid()")[0]
    folder = _folder(caller.experiment_id)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{call_id}.json.gz").write_bytes(gzip.compress(given_bytes))
    for k, png in enumerate(sheets):
        (folder / f"{call_id}-{k}.png").write_bytes(png)
    return call_id


def _row(r):
    return {
        "id": r["id"],
        "experiment_id": r["experiment_id"],
        "agent": r["agent"],
        "chat": r["chat_id"],
        "job": r["job_id"],
        "tool": r["tool"],
        "arguments": json.loads(r["arguments_json"]),
        "ok": bool(r["ok"]),
        "error": r["error_code"],
        "given_bytes": r["given_bytes"],
        "sheets": r["sheets"],
        "took_ms": r["took_ms"],
        "at": r["called_at"],
    }


def calls(db, experiment_id, job_id=None, tool=None):
    """The calls of a place (an experiment, or the library with None), the newest first, without
    what they were given (one call by its id gives that: given)."""
    where, params = ["experiment_id IS ?"], [experiment_id]
    if job_id:
        where.append("job_id=?")
        params.append(job_id)
    if tool:
        where.append("tool=?")
        params.append(tool)
    return [
        _row(r)
        for r in db.execute(
            f"SELECT * FROM agent_calls WHERE {' AND '.join(where)} ORDER BY id DESC",
            params,
        )
    ]


def inputs(db, experiment_id, proposal):
    """The successful reads in this answer strictly before it made this proposal."""
    from . import jobs, proposals

    row = proposals.box_row(db, proposal)
    if row["experiment_id"] != experiment_id:
        return []
    at = row["created_at"]
    job = jobs.answering(db, experiment_id, row["agent"], row["from_event_id"], at)
    if job is None:
        return []
    return [
        _row(r)
        for r in db.execute(
            "SELECT * FROM agent_calls WHERE experiment_id IS ? AND job_id=? AND agent=?"
            " AND chat_id IS ? AND ok=1 AND tool IN ('read','look') AND called_at<? ORDER BY id",
            (experiment_id, job, row["agent"], row["chat_id"], at),
        )
    ]


def sheet(db, experiment_id, call_id, index):
    row = db.one(
        "SELECT sheets FROM agent_calls WHERE id=? AND experiment_id=?",
        (call_id, experiment_id),
    )
    if row and 0 <= index < row["sheets"]:
        path = _folder(experiment_id) / f"{call_id}-{index}.png"
        if path.is_file():
            return path
    return None


def given(db, call_id, experiment_id):
    """One call with what the worker was given, as it was given (and its sheets' file names)."""
    r = db.one(
        "SELECT * FROM agent_calls WHERE id=? AND experiment_id IS ?",
        (call_id, experiment_id),
    )
    if r is None:
        return None
    folder = _folder(r["experiment_id"])
    try:
        raw = gzip.decompress((folder / f"{r['id']}.json.gz").read_bytes())
    except (FileNotFoundError, gzip.BadGzipFile, EOFError, zlib.error):
        return {**_row(r), "missing": "call_archive"}
    if hashlib.sha256(raw).hexdigest() != r["given_sha256"]:
        return {**_row(r), "missing": "call_archive"}
    return {
        **_row(r),
        "given": json.loads(raw),
        "sheet_files": [f"{r['id']}-{k}.png" for k in range(r["sheets"])],
    }
