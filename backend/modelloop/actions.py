"""The decisions and what can be done with each type (definition 4): one list, from which the
screen's buttons, a worker's proposals, the tools' kinds and a decision's place all come. Written
as annotation's (agent_app/actions.py: types design 8, its definition 22.2). A decision's place
(stage) is where on the screen it belongs, from its tool by these rules, never as the AI says:
the library, the plan (the purpose tab), a trial (the results tab).

A decision's tool is the MCP tool the server runs when it is decided. A worker's proposal of it
is decided by a person (in the talk or the band); a person's own press of it is done at once (it
is the person's decision); the outside calls the tool itself. Each is recorded as a decision of
its kind (decisions.record). A decision is added here when the route that carries it out is.
"""

from dataclasses import dataclass

from . import system
from .errors import ApiError


def execution_blocked(tool):
    """These decisions start a run, resume execution or load weights to check a model.
    A proposal of any of them may still be prepared and kept for later."""
    return not system.MODEL_EXECUTION and tool in (
        "trial_run",
        "experiment_start",
        "shelf_add",
    )


def require_available(tool):
    if execution_blocked(tool):
        raise ApiError(
            409,
            "model_execution_unavailable",
            "This installation supports reviewing records and planning. Run models on Linux.",
        )


def _plan(_args):
    return "plan"


def _trial(_args):
    return "trial"


def _library(_args):
    return "library"


def _none(_args):
    return None


@dataclass(frozen=True)
class Decision:
    kind: str  # decisions.kind
    scope: str  # "experiment": of one experiment; "library": of none (making one)
    stage: object  # args -> the place it is at (proposals.bot)
    step: object  # args -> a step of the place (proposals.step), or None
    # What it does is not only added: it removes, stops or overwrites (the MCP hint).
    destructive: bool = False


DECISIONS = {
    # An experiment made, new or from another (definition 2: a variation keeps the goal, the
    # measure and the evaluation images of the one it comes from).
    "experiment_create": Decision("experiment", "library", _library, _none),
    # The plan's items changed: goal, measure, limits, budget, what is left to the worker.
    "plan_set": Decision("plan", "experiment", _plan, _none),
    # A trial run (definition 4: by the scope left to the worker; "consult", the default, has it
    # proposed): its program, compared with a trial, one run per seed in the line of work.
    "trial_run": Decision("trial", "experiment", _trial, _none),
    # Starting the experiment, or going on after it stopped (definition 11): its plan as it is
    # then is the one it goes on with.
    "experiment_start": Decision("start", "experiment", _plan, _none),
    # Stopping it: its runs waiting or going stop, and no trial runs until it is started again.
    "experiment_stop": Decision("stop", "experiment", _plan, _none, destructive=True),
    # Stopping one trial: its runs waiting or going stop; the experiment goes on (annotation's
    # run_stop: a run is stopped by a decision. Here the runs one decision started are a trial,
    # so they are stopped together).
    "trial_stop": Decision("trial_stop", "experiment", _trial, _none, destructive=True),
    # Adopting a trial: test is scored once with its best run, and the experiment ends.
    "trial_adopt": Decision("adopt", "experiment", _trial, _none),
    # A model added to the shelf (definition 4; shelf.py): checked, then usable by plans.
    "shelf_add": Decision("shelf_add", "library", _library, _none),
    # A model taken off the shelf: no new plan names it; past experiments keep naming it.
    "shelf_retire": Decision(
        "shelf_retire", "library", _library, _none, destructive=True
    ),
}
DECISION_TOOLS = tuple(DECISIONS)

# type -> [(name, decision tool or None, method, path for a person's press or None)]
ACTIONS = {
    "plan": [("set", "plan_set", "POST", "/v1/experiments/{experiment_id}/plan")],
    "trial": [
        ("run", "trial_run", "POST", "/v1/experiments/{experiment_id}/trials"),
        ("adopt", "trial_adopt", "POST", "/v1/experiments/{experiment_id}/adopt"),
        (
            "stop",
            "trial_stop",
            "POST",
            "/v1/experiments/{experiment_id}/trials/{number}/stop",
        ),
    ],
    "experiment": [
        ("start", "experiment_start", "POST", "/v1/experiments/{experiment_id}/start"),
        ("stop", "experiment_stop", "POST", "/v1/experiments/{experiment_id}/stop"),
    ],
    "model": [
        ("add", "shelf_add", "POST", "/v1/library/shelf"),
        ("retire", "shelf_retire", "POST", "/v1/library/shelf/{name}/retire"),
    ],
}


def place(tool, args):
    """(stage, step) of a decision, from the tool and its arguments by the list's rules, not as
    the AI says."""
    decision = DECISIONS[tool]
    return decision.stage(args), decision.step(args)


def action_listing():
    """The list for the screen: per type, each action's name, whether a worker's proposal of it
    is a decision, and how a person's press is done."""
    return {
        kind: [
            {"name": name, "decision_tool": tool, "method": method, "path": path}
            for name, tool, method, path in actions
        ]
        for kind, actions in ACTIONS.items()
    }
