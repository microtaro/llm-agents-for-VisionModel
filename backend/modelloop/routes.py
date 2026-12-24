"""The /v1 HTTP entry points of experiments, their plans and their trials (as annotation's
agent_app/routes.py is of its datasets). Routes only call the modules."""

from typing import Annotated

from fastapi import APIRouter, Query, Request
from fastapi.responses import FileResponse, Response

from . import (
    actions,
    adoption,
    experiments,
    facts,
    figures,
    plans,
    remote,
    runner,
    snapshot,
    stops,
    system,
    trials,
)
from .config import VAR
from .decisions import by_of
from .errors import ApiError

router = APIRouter(prefix="/v1")


@router.post("/experiments", status_code=201)
def create_experiment_route(request: Request, body: experiments.ExperimentInput):
    return experiments.create_experiment(
        request.app.state.db, request.app.state.jobs, body, by_of(request)
    )


@router.get("/experiments")
def list_experiments_route(request: Request):
    return experiments.list_experiments(request.app.state.db)


@router.get("/library/activity")
def library_activity_route(request: Request):
    return facts.library_activity(request.app.state.db)


@router.get("/library/snapshots/{snapshot_id}/samples")
def library_samples_route(
    snapshot_id: str, large: bool = False, label_id: str | None = None
):
    if snapshot_id not in snapshot.ids(VAR):
        raise ApiError(404, "no_snapshot", "No such snapshot")
    try:
        return figures.training_samples(
            VAR, snapshot_id, large=large, label_id=label_id
        )
    except (OSError, ValueError, KeyError) as exc:
        raise ApiError(422, "no_snapshot", "Cannot read training examples") from exc


@router.get("/experiments/{experiment_id}")
def get_experiment_route(request: Request, experiment_id: str):
    return experiments.get_experiment(request.app.state.db, experiment_id)


@router.get("/experiments/{experiment_id}/plan")
def get_plan_route(request: Request, experiment_id: str):
    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    return plans.latest(db, experiment_id)


@router.post("/experiments/{experiment_id}/plan")
def set_plan_route(request: Request, experiment_id: str, body: plans.PlanInput):
    return plans.set_plan(
        request.app.state.db,
        request.app.state.jobs,
        experiment_id,
        body,
        by_of(request),
    )


@router.post("/experiments/{experiment_id}/plan/draft")
def draft_plan_route(request: Request, experiment_id: str, body: plans.PlanInput):
    """A worker writes the plan itself before the experiment first starts (not a decision)."""
    return plans.draft(
        request.app.state.db,
        request.app.state.jobs,
        experiment_id,
        body,
        by_of(request).who,
        request.headers.get("x-modelloop-job") or None,
    )


@router.post("/experiments/{experiment_id}/plan/begin")
def begin_plan_route(request: Request, experiment_id: str):
    """The person opened an experiment that has not started: its plan stage begins (annotation's
    start_interview, on opening an empty plan): the steward is woken once. The job id, or None
    when it started, something moves or waits, or the steward was woken already."""
    from . import progress  # progress reads the experiments' boxes and talks

    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    return {
        "job_id": progress.begin_plan(db, VAR, request.app.state.jobs, experiment_id)
    }


@router.get("/experiments/{experiment_id}/plan/state")
def plan_state_route(request: Request, experiment_id: str):
    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    return plans.state(db, experiment_id)


@router.post("/experiments/{experiment_id}/trials", status_code=201)
def run_trial_route(request: Request, experiment_id: str, body: trials.TrialInput):
    """A trial run, a decision (trial_run): the trial and its runs, each run a job of the line."""
    actions.require_available("trial_run")
    db = request.app.state.db
    by = by_of(request)
    first = stops.begin(db, VAR, experiment_id, by)
    with db.transaction():
        if first:
            stops.begun(db, experiment_id, by)
        stops.refuse_runs(db, experiment_id, len(body.seeds))
        made = trials.create_trial(db, VAR, experiment_id, body, by)
    for run in made["runs"]:
        request.app.state.jobs.enqueue(
            experiment_id,
            None,
            "run",
            f"{made['number']}-{run['number']}",
            run_id=run["id"],
        )
    return made


@router.get("/experiments/{experiment_id}/trials")
def list_trials_route(request: Request, experiment_id: str):
    return trials.list_trials(request.app.state.db, experiment_id)


def _stop_runs(request, runs):
    """Runs stopped after the decision to: a waiting one ends at once, a going one when its box
    is killed; one that ended meanwhile is left."""
    for run in runs:
        try:
            if request.app.state.jobs.stop_run(run["id"]) == "queued":
                request.app.state.training.stopped_waiting(run["id"])
        except ApiError as exc:
            if exc.code != "run_ended":
                raise


@router.post("/experiments/{experiment_id}/trials/{number}/stop")
def stop_trial_route(request: Request, experiment_id: str, number: int):
    """A trial stops (trial_stop): its runs waiting or going; the experiment goes on."""
    db = request.app.state.db
    stopped = stops.stop_trial(db, experiment_id, number, by_of(request))
    trial = trials.trial_row(db, experiment_id, number)
    _stop_runs(request, stops.active_runs(db, experiment_id, trial["id"]))
    return stopped


@router.post("/experiments/{experiment_id}/start")
def start_route(request: Request, experiment_id: str):
    """The experiment starts or goes on (experiment_start)."""
    actions.require_available("experiment_start")
    return stops.start(request.app.state.db, experiment_id, by_of(request))


@router.post("/experiments/{experiment_id}/stop")
def stop_route(request: Request, experiment_id: str):
    """The experiment stops (experiment_stop): its runs waiting end at once, those going when
    their box is killed."""
    db = request.app.state.db
    stopped = stops.stop(db, experiment_id, by_of(request))
    _stop_runs(request, stops.active_runs(db, experiment_id))
    return stopped


@router.post("/experiments/{experiment_id}/adopt")
def adopt_route(request: Request, experiment_id: str, body: adoption.AdoptInput):
    """A trial adopted (adopt): test scored once, and the experiment ends."""
    return adoption.adopt(
        request.app.state.db, VAR, experiment_id, body, by_of(request)
    )


@router.get("/experiments/{experiment_id}/status")
def status_route(request: Request, experiment_id: str):
    return stops.status(request.app.state.db, VAR, experiment_id)


@router.get("/experiments/{experiment_id}/figures/basic/{axis}")
def basic_figures_route(request: Request, experiment_id: str, axis: str):
    """The basic figures of a tab (definition 10), made from the records now."""
    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    return {"figures": figures.basic(db, VAR, experiment_id, axis)}


@router.get("/experiments/{experiment_id}/figures/shown")
def shown_figures_route(request: Request, experiment_id: str, axis: str | None = None):
    """The figures shown by question (definition 10: the right's ③), newest first."""
    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    return {"figures": figures.shown(db, experiment_id, axis)}


@router.post("/experiments/{experiment_id}/figures/look")
def look_route(request: Request, experiment_id: str, body: figures.LookInput):
    """A worker looks at a figure: its values, kept as a line of its chat."""
    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    agent = request.headers.get("x-modelloop-agent")
    if agent is None:
        raise ApiError(
            403,
            "worker_only",
            "A look is a worker's; a person sees the figure on the right",
        )
    job = request.headers.get("x-modelloop-job") or None
    return {"figure": figures.look(db, VAR, experiment_id, body, agent, job)}


@router.get("/experiments/{experiment_id}/figures/sheet")
def sheet_route(
    request: Request,
    experiment_id: str,
    where: Annotated[figures.FigureWhere, Query()],
):
    """A figure's images on one PNG (what a worker sees of them), by every condition the figure
    takes (figures.FigureWhere), so the sheet is of the same images as the figure's values."""
    db = request.app.state.db
    experiments.experiment_row(db, experiment_id)
    png = figures.sheet(db, VAR, experiment_id, where.model_dump())
    if png is None:
        raise ApiError(404, "no_images", "This figure has no images")
    return Response(png, media_type="image/png")


@router.get("/experiments/{experiment_id}/images/{sha}")
def image_route(
    request: Request, experiment_id: str, sha: str, width: int | None = None
):
    """An image a figure shows: train's and the validation splits' only, never test's. With a
    width, an image larger than it comes made smaller (a JPEG), so a grid of large images loads."""
    path = figures.image_path(request.app.state.db, VAR, experiment_id, sha)
    if path is None:
        raise ApiError(404, "not_found", "No such image to show")
    smaller = figures.smaller(path, width) if width else None
    if smaller is None:
        return FileResponse(path, media_type="image/png")
    return Response(smaller, media_type="image/jpeg")


@router.get("/runtime")
def runtime():
    """What the model side can use now (runner.machine)."""
    return {"model_execution": system.MODEL_EXECUTION, **runner.machine_here()}


@router.get("/machines")
def machines_route():
    """The places a plan's runs may go (the plan's machine): this one, local, with its name and
    whether it has a GPU; then the other machines of this machine's list (remote.machines), each
    with whether it has one. Their hosts are not given."""
    if not system.MODEL_EXECUTION:
        return {"items": []}
    here = runner.machine_here()
    return {
        "items": [
            {"name": "local", "here": here["name"], "gpu": bool(here.get("cuda"))},
            *(
                {"name": name, "gpu": bool(m.get("gpu"))}
                for name, m in remote.machines().items()
            ),
        ]
    }
