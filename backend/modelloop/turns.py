"""The person's turns (definition 44): what waits for a person in each place (the library and
every experiment), counted where the workers' counts are (agents.counts), and cleared at once:
boxes not done, questions not answered, trouble seen. Clearing changes no data.
"""

from fastapi import APIRouter, Request
from pydantic import Field

from .actors import who_of
from .agent_chat import close_line, waiting_lines
from .agents import counts
from .errors import ApiError, Model
from .experiments import experiment_row, experiment_rows
from .proposals import decline, see_trouble, waiting_boxes

router = APIRouter(prefix="/v1")


def _place(db, experiment_id, name, number=None):
    found = counts(db, experiment_id).values()
    place = {
        "experiment_id": experiment_id,
        "name": name,
        "number": number,
        "pending": [item for count in found for item in count["pending"]],
        **{k: sum(c[k] for c in found) for k in ("boxes", "questions", "trouble")},
    }
    return {**place, "count": place["boxes"] + place["questions"] + place["trouble"]}


def turns(db):
    """Every place with something waiting for the person, the library first, and the sum."""
    places = [_place(db, None, None)] + [
        _place(db, r["id"], r["name"], r["number"]) for r in experiment_rows(db)
    ]
    places = [p for p in places if p["count"]]
    return {"count": sum(p["count"] for p in places), "places": places}


def _clear_place(db, experiment_id, actor, cleared):
    for row in waiting_boxes(db, experiment_id):
        decline(db, row["id"], actor)
        cleared["boxes"] += 1
    cleared["trouble"] += see_trouble(db, experiment_id)
    for row in waiting_lines(db, experiment_id):
        close_line(db, row, actor)
        cleared["questions" if row["kind"] == "question" else "trouble"] += 1


def clear(db, experiment_id, actor):
    """Clear what waits for the person in one experiment, or everywhere (None)."""
    cleared = {"boxes": 0, "questions": 0, "trouble": 0}
    if experiment_id:
        experiment_row(db, experiment_id)
    places = (
        [experiment_id]
        if experiment_id
        else [None] + [r["id"] for r in experiment_rows(db)]
    )
    for place in places:
        _clear_place(db, place, actor, cleared)
    return cleared


class ClearInput(Model):
    reviewed: list[str] | None = None
    experiment_id: str | None = Field(
        None, description="The experiment whose turns are cleared; null: every place."
    )


@router.get("/turns")
def get_turns(request: Request):
    return turns(request.app.state.db)


@router.post("/turns/clear")
def clear_turns(request: Request, body: ClearInput):
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Only a person clears the person's turns")
    db = request.app.state.db
    with db.transaction():
        if body.reviewed is not None:
            current = [
                str(item["id"])
                for place in turns(db)["places"]
                if body.experiment_id is None
                or place["experiment_id"] == body.experiment_id
                for item in place["pending"]
            ]
            if sorted(body.reviewed) != sorted(current):
                raise ApiError(409, "reply_changed", "Pending items changed")
        return clear(db, body.experiment_id, who_of(request))
