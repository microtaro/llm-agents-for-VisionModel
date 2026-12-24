import json

from fastapi import APIRouter, Request
from pydantic import Field, ValidationError

from . import actors, decisions, plans
from .agent_chat import (
    ask,
    close_event,
    current_reply,
    jobs_of,
    language_of,
    line_at,
    place_of,
    waiting_lines,
)
from .db import now
from .errors import ApiError, Model, not_found

router = APIRouter(prefix="/v1")
OPTIONS = 3


def question_schema():
    """A worker's question in its answer: its words and its options."""
    return {
        "type": "object",
        "properties": {
            "text": {"type": "string"},
            "options": {
                "type": "array",
                "maxItems": OPTIONS,
                "items": {
                    "type": "object",
                    "properties": {
                        "label": {"type": "string"},
                        "recommend": {"type": "boolean"},
                        # The plan's items it writes when chosen, as JSON; null: words only.
                        "plan": {"type": ["string", "null"]},
                    },
                    "required": ["label", "recommend", "plan"],
                    "additionalProperties": False,
                },
            },
        },
        "required": ["text", "options"],
        "additionalProperties": False,
    }


def valued(db, experiment_id, question):
    """(the question's data, the options dropped with why): the first OPTIONS options, each
    plan it carries checked as the plan's items (an experiment's only), and the plan they stand
    on (premise) when one carries a plan."""
    options, dropped = [], []
    for option in question["options"][:OPTIONS]:
        given = None
        if option.get("plan"):
            try:
                if experiment_id is None:
                    raise ValueError("a plan is of an experiment")
                # Checked as a decision checks it (the task's shelf, the snapshot's images), so
                # an option the person may choose is one the plan can take.
                given = plans.checked(
                    db,
                    experiment_id,
                    plans.PlanInput.model_validate_json(option["plan"]),
                )
                if not given:
                    raise ValueError("it writes no item")
            except (ValueError, ValidationError, ApiError) as exc:
                dropped.append(
                    {
                        "label": option["label"],
                        "reason": f"its plan cannot be written: {exc}",
                    }
                )
                continue
        options.append(
            {"label": option["label"], "recommend": option["recommend"], "plan": given}
        )
    data = {"options": options}
    if any(o["plan"] for o in options):
        data["premise"] = {"plan_id": plans.latest(db, experiment_id)["id"]}
    return data, dropped


def outdate(db, experiment_id):
    """Inside a plan write's transaction: the experiment's open questions with values closed as
    stale, since they stood on the plan before it (annotation's outdate_questions)."""
    for row in waiting_lines(db, experiment_id):
        data = json.loads(row["data_json"] or "{}")
        if row["kind"] == "question" and data.get("premise"):
            close_event(db, row["id"], {**data, "stale": True})


class AnswerInput(Model):
    option: int
    # The option's words as the screen showed them: the person's line.
    words: str | None = Field(None, max_length=500)


def answer(jobs, experiment_id, agent, event_id, index, by, words=None, lang=None):
    """A person chose an option of a question: the question closed and the option's words (as
    the screen showed them) sent on to the worker."""
    db = jobs.db
    row = line_at(db, event_id, experiment_id, agent)
    if row is None or row["kind"] != "question":
        raise not_found("Question")
    data = json.loads(row["data_json"] or "{}")
    if row["closed_at"] or current_reply(db, row["chat_id"]) != {
        "line": event_id,
        "ids": [],
    }:
        raise ApiError(409, "question_closed", "The question is answered or set aside")
    options = data.get("options") or []
    if not 0 <= index < len(options):
        raise ApiError(
            422, "invalid_input", "No such option", {"options": len(options)}
        )
    chosen = options[index].get("plan")
    if (
        chosen
        and (data.get("premise") or {}).get("plan_id")
        != plans.latest(db, experiment_id)["id"]
    ):
        close_event(db, event_id, {**data, "stale": True})
        raise ApiError(
            409, "question_stale", "The plan changed since this was asked: ask again"
        )
    data["answered"] = {"option": index, "by": by, "at": now()}
    if not close_event(db, event_id, data):
        raise ApiError(409, "question_closed", "The question is answered or set aside")
    if chosen:
        # The person's decision: the items the option carries written as theirs.
        plans.set_plan(
            db,
            jobs,
            experiment_id,
            plans.PlanInput.model_validate(chosen),
            decisions.By(by),
        )
    said = (words or "").strip() or options[index]["label"]
    return ask(
        jobs,
        experiment_id,
        agent,
        said,
        by,
        data={"answer_to": event_id},
        chat_id=row["chat_id"],
        lang=lang,
    )


@router.post(
    "/experiments/{experiment_id}/agents/{agent}/events/{event_id}/answer",
    status_code=202,
)
@router.post("/library/agents/{agent}/events/{event_id}/answer", status_code=202)
def answer_route(request: Request, agent: str, event_id: int, body: AnswerInput):
    if request.headers.get("x-modelloop-agent"):
        raise ApiError(403, "agent_scope", "Only a person answers a question")
    return answer(
        jobs_of(request),
        place_of(request),
        agent,
        event_id,
        body.option,
        actors.who_of(request),
        body.words,
        language_of(request),
    )
