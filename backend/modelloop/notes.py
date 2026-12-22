"""The experiment's notes (annotation's agent_app/notes.py): what a worker found that the other
workers should know (Grok Bot keeps such facts in one place every bot reads; here a
conversation is one worker's, the data is everyone's, and a note is how a finding travels).
A note changes no data a person relies on, so it is no box; its worker is kept.
"""

from typing import Annotated

from fastapi import APIRouter, Request
from pydantic import StringConstraints

from .db import now
from .errors import Model
from .experiments import experiment_row

router = APIRouter(prefix="/v1")
SHOWN = 20  # notes a worker reads with every answer, newest first


class NoteInput(Model):
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
    ]


def note_out(row):
    return {
        "id": row["id"],
        "agent": row["agent"],
        "text": row["text"],
        "created_at": row["created_at"],
    }


def latest_notes(db, experiment_id, limit=SHOWN):
    return [
        note_out(r)
        for r in db.execute(
            "SELECT * FROM notes WHERE experiment_id=? ORDER BY id DESC LIMIT ?",
            (experiment_id, limit),
        )
    ]


@router.get("/experiments/{experiment_id}/notes")
def list_notes_route(request: Request, experiment_id: str):
    db = request.app.state.db
    experiment_row(db, experiment_id)
    return {"notes": latest_notes(db, experiment_id, 200)}


@router.post("/experiments/{experiment_id}/notes", status_code=201)
def add_route(request: Request, experiment_id: str, body: NoteInput):
    db = request.app.state.db
    experiment_row(db, experiment_id)
    # The worker the server bound the call to (its MCP headers), else the person.
    agent = request.headers.get("x-modelloop-agent") or "person"
    with db.transaction():
        db.execute(
            "INSERT INTO notes(experiment_id, agent, text, created_at) VALUES(?,?,?,?)",
            (experiment_id, agent, body.text, now()),
        )
    row = db.one("SELECT * FROM notes WHERE id=last_insert_rowid()")
    return note_out(row)
