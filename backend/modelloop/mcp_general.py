"""The AI's MCP tools, each a few calls of the HTTP API (annotation's agent_app/mcp_general.py).
Records change only through the same API the screen uses; reading writes nothing. Things are
read by their type and conditions, the same as a worker shows them (read).

Each tool is of a kind: read, write (a note: nothing a person relies on changes), propose (a
decision made ready for a person) or decision (one of actions.DECISIONS: the outside calls it, a
worker proposes it).
"""

import functools
import operator
from dataclasses import dataclass
from typing import Annotated, Literal
from urllib.parse import quote

from pydantic import Field, StringConstraints, ValidationError, model_validator

from .actions import DECISION_TOOLS, DECISIONS
from .errors import Model, invalid
from .experiments import ExperimentInput
from .figures import LookInput, comparison_cells, expected_cells, sheet_index
from .object_types import TYPES, types_words
from .plans import PlanInput
from .shelf import ShelfEntry
from .thoughts import ThoughtInput
from .trials import EXPECTED_IMAGES, ExpectedImage, TrialInput


class ExperimentIn(Model):
    experiment_id: str = Field(description="The experiment.")


class NoteIn(ExperimentIn):
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)
    ]


class PlanSetIn(PlanInput):
    experiment_id: str = Field(description="The experiment whose plan changes.")


class PlanWriteIn(PlanInput):
    experiment_id: str = Field(description="The experiment whose plan you write.")


class ThoughtWriteIn(ThoughtInput):
    experiment_id: str = Field(description="The experiment the thought is of.")


class TrialRunIn(TrialInput):
    experiment_id: str = Field(description="The experiment the trial is of.")


class LookIn(LookInput):
    experiment_id: str = Field(description="The experiment.")


@dataclass(frozen=True)
class Looked:
    """Returned records and their exact image selection, to render only once."""

    data: dict
    cells: list[dict]


class AdoptIn(ExperimentIn):
    trial: int = Field(description="The number of the trial adopted (試行 3).")


class TrialStopIn(ExperimentIn):
    trial: int = Field(description="The number of the trial stopped (試行 3).")


class ShelfRetireIn(Model):
    name: str = Field(description="The shelf model's name (read type shelf_model).")
    why: str | None = Field(None, max_length=500, description="Why it is taken off.")


class ReadIn(Model):
    """Things of one type by an id or conditions."""

    type: Literal[tuple(TYPES)]
    id: str | None = Field(
        None,
        max_length=200,
        description="One thing: an experiment's, a snapshot's, a decision's, a proposal's id,"
        " a plan's or a note's number; an experiment's id to read that experiment.",
    )
    where: dict[str, str | int | float | bool | list[str]] | None = Field(
        None, description="Conditions {field: value}, only the type's fields."
    )
    experiment_id: str | None = Field(
        None,
        description="The experiment; none at the library (experiment, snapshot, decision,"
        " paper, settings only).",
    )


# Each decision's input (actions.DECISIONS): the tool's own, called or proposed.
DECISION_INPUTS = {
    "experiment_create": ExperimentInput,
    "plan_set": PlanSetIn,
    "trial_run": TrialRunIn,
    "experiment_start": ExperimentIn,
    "experiment_stop": ExperimentIn,
    "trial_stop": TrialStopIn,
    "trial_adopt": AdoptIn,
    "shelf_add": ShelfEntry,
    "shelf_retire": ShelfRetireIn,
}
assert set(DECISION_INPUTS) == set(DECISIONS), "Every decision has its tool's input"
# The union of the inputs, made from the list.
DecisionArgs = functools.reduce(operator.or_, DECISION_INPUTS.values())


def _of_the_tool(data):
    """args by the tool's own input type (a smart union could pick a near one), with the
    proposal's experiment in them for a decision of an experiment; wrong ones say where
    (args.…)."""
    tool = data.get("tool")
    if tool not in DECISION_INPUTS or not isinstance(data.get("args"), dict):
        return data
    args, model = dict(data["args"]), DECISION_INPUTS[tool]
    names_experiment = "experiment_id" in model.model_fields
    if (
        DECISIONS[tool].scope == "experiment"
        and names_experiment
        and data.get("experiment_id")
    ):
        args.setdefault("experiment_id", data["experiment_id"])
    try:
        return {**data, "args": model.model_validate(args)}
    except ValidationError as exc:
        raise ValidationError.from_exception_data(
            exc.title,
            [
                {
                    "type": e["type"],
                    "loc": ("args", *e["loc"]),
                    "input": e["input"],
                    **({"ctx": e["ctx"]} if "ctx" in e else {}),
                }
                for e in exc.errors()
            ],
        ) from exc


class GroundIn(Model):
    """One thing the proposal stands on, as a show names it."""

    type: Literal[tuple(TYPES)]
    id: str | None = Field(None, max_length=200, description="One thing by its id.")
    where: dict[str, str | int | float | bool] = Field(
        default_factory=dict,
        description="Conditions {field: value}, the type's fields.",
    )
    title: str = Field("", max_length=200, description="A short name of it.")


class ProposalIn(Model):
    """A decision made ready for the person."""

    experiment_id: str | None = Field(
        None,
        description="The experiment of a decision of an experiment; none for one of the"
        " library (experiment_create).",
    )
    tool: Literal[DECISION_TOOLS] = Field(
        description="The decision: one of the decision tools (tools/list), by name."
    )
    args: DecisionArgs = Field(
        description="The arguments of the tool, as that tool takes them (its input schema)."
        " experiment_id of an experiment's decision is the proposal's."
    )
    title: str = Field(description="One line, in the person's language: what it does.")
    reason: str = Field(description="One line, in the person's language: why now.")
    kind: Literal["observation", "knowledge", "exploration"] = Field(
        description="What it stands on: observation (something you looked at is wrong or"
        " lacking), knowledge (a way known to work for such a problem), exploration (nothing"
        " seen points anywhere; a try)."
    )
    grounds: list[GroundIn] = Field(
        min_length=1,
        max_length=8,
        description="Give 1 to 8 grounds, each a type with an id or conditions as read"
        " names them (exploration: the things you looked at and found nothing in). The person"
        " sees them on the right; one that finds nothing is refused.",
    )
    expectation: str = Field(
        min_length=1,
        max_length=1000,
        description="In the person's language, one or two lines: which value should move which"
        " way if it works (not a number you cannot know), and what it says if it does not.",
    )
    expected: Literal["up", "down"] | None = Field(
        None,
        description="A trial run with a base: the way the main metric on val_select should go"
        " against the base (up or down). The person sees it beside the result: hit, miss or"
        " unchanged.",
    )
    expected_images: list[ExpectedImage] | None = Field(
        None,
        min_length=1,
        max_length=EXPECTED_IMAGES,
        description="A trial run with a base: up to 4 val_select images it should change (from"
        " the base's trial_mistakes or trial_image), each {image: sha, change: predicted change}. The"
        " person sees each one as the base got it, and after the run beside this trial's"
        " (figure trial_expected): errors fewer, the same or more. Not for the features task.",
    )

    @model_validator(mode="before")
    @classmethod
    def args_of_the_tool(cls, data):
        return _of_the_tool(data) if isinstance(data, dict) else data

    # Whether the decision is of an experiment or of the library is checked where the proposal
    # is made (proposals.with_experiment), for every way in.
    @model_validator(mode="after")
    def args_are_the_tools(self):
        if type(self.args) is not DECISION_INPUTS[self.tool]:
            raise ValueError(f"args are not those of {self.tool}")
        return self


@dataclass(frozen=True)
class Tool:
    description: str
    input: type
    kind: str  # read, write, propose or decision


GENERAL = {
    "read": Tool(
        "Read things of one type, by an id or by conditions: the same types and conditions"
        " a show of yours names (what you can show, you can read). "
        + types_words()
        + " At the library (no experiment open) experiment (every experiment), snapshot"
        " (every snapshot there is), decision (the experiments made), paper, shelf_model and settings; the"
        " other types of an experiment you name with experiment_id. experiment, in one: its"
        " number, name, snapshot, the experiment it is a variation of, and its plan now. plan:"
        " the plan now (all true: every write of it). trial: each trial's base, aim, program, the"
        " plan's write in force when it was decided (plan_id), the thought it checks and its"
        " runs; trial_path: one trial (where.trial) or all, with its card, evidence, thought"
        " at proposal time and now, decision, measurements and later uses. The base is the"
        " trial changed. Sources name the results read, which can differ from that base."
        " trial_changes (trial, against, optional seed): use the same seed for both trials or omit for each representative. With an explicit image, returns a numbered sheet: the photo and, for boxes or masks, truth and each trial’s predictions."
        " category more or fewer errors, changed output at equal errors, confidence only, same,"
        " expected (named images vs the base), or all. Give image (sha) to inspect that pair."
        " thought: each thought now, its hypothesis, check, state, result and trials (all"
        " true: every write of them); run: how each run ended, what it used (time, memory, latency, model size), the"
        " tail of its error, what its records lack and what it ran on (machine); run_evaluation: each scored run's"
        " scores on val_select and val_watch. experiment_status: whether the experiment goes, the budget used, and"
        " why a trial cannot run now (reasons: not_started, stopped, budget, failures,"
        " plateau, adopted). experiment_now: whose turn it is (server, answering, person, steward, ended)"
        " and what moves: each run going or waiting, with its steps so far, the answers going"
        " and the boxes and questions waiting. experiment_adoption: the trial adopted and its one score on"
        " test. figure (name, trial?): a figure's values as the screen draws them, with its axes'"
        " names (plan_samples: the plan's samples, each image's true label as the model is to"
        " give it, trials_map, trials_curve (give trial and optional against to read observation: split series, actual steps, milestones. Default is the best run per trial. by_seed gives seed-specific final scores. Give seed to read the same seed in both trials; with series and step, optionally from_step, read the exact point or interval; omit trial for normalized losses), trials_training: each trial's loss, learning rate and"
        " val_watch at each epoch's end, trials_usage: each trial's training time, latency and"
        " memory, trial_fit, trial_confusion, trial_by_class, trials_by_class: each class's value"
        " across the trials, trial_found, trial_thresholds (trial, optional cutoff, max_missed and/or max_extra): val_select"
        " found, missed and extra counts at several cutoffs for each seed. Count limits yield the exact common cutoff interval for all runs. trial_mistakes, trial_expected: a trial proposal's"
        " expected images as the base and the trial got them, data_classes, data_samples (training examples, optional label and image sha),"
        " trials_models: each trial's model as its program said it and what it changed from its"
        " base, trial_structure: layers vs base (module: path or subtree), trial_program: the"
        " diff and layer declarations against its base. With proposal id, review has the plan,"
        " reasons, sources and saved measurements. Specify series, curve_call and step to read"
        " a particular point. thought where.write identifies a historical version."
        " proposal (history true): compact index including declined and withdrawn proposals and"
        " the person’s decline_reason, even before the recent list; read one by id for details."
        " agent_call (before_proposal: proposal id): successful reads and looks of the same answer"
        " before that proposal. Use call: id for the saved response and any original PNG sheets"
        " (zero-based included_sheets, missing_sheets). A read is not a cited ground."
        " scoring_state:"
        " the scoring's metric, on how many images, the best"
        " trial's value, distance to the ceiling and limits, each trial's runs' spread. data_facts:"
        " each split's counts by class, how far val_select's shares are from train's, what the"
        " snapshot did not check. estimate: before the first trial, the images a run learns from"
        " and is measured on, and for each model the plan names its prediction timed on the"
        " plan's machine and what a run takes at 10 epochs by part (or why it has no measure"
        " yet). trial_facts (trial: n, optional records_only: true skips checkpoint computation and individual mistakes): one trial's runs, mean and spread, where the"
        " metric is lost, how training went (curve, fit) and its wrong images. trial_compare (a, b):"
        " trial a minus b, including by_seed for each matched seed (seed_order [b, a]), the mean difference with its 95% interval on the same images and whether"
        " it is beyond the runs' spread. Each side includes representative (chosen run, seed, model,"
        " usage including device, and counts at the given score). The comparison does not change"
        " a trial's base. A derived type says missing (a reason) when it cannot be"
        " derived. paper: your stored research library shared across experiments. where={q: keywords}"
        " searches titles, tags and full text, returning previews; empty lists titles. Use short terms,"
        " spaces mean AND. where={paper_id, q} searches within a document. Up to 20 results; use offset."
        " Read where={paper_id,part} for the actual text, page and source to cite."
        " shelf_model: the shelf of pretrained models a program can load,"
        " with the line that loads each. settings: the app's settings, read only (a person"
        " changes them on the settings screen).",
        ReadIn,
        "read",
    ),
    "proposal_make": Tool(
        "Make a decision ready for the person to decide, instead of doing it: the decision's"
        " tool (any decision tool), its arguments as that tool takes them, a title, the"
        " reason, its kind, its grounds (what you looked at) and its expectation; a trial run"
        " with a base also its expected way (up or down: the main metric on val_select against"
        " the base) and, where the change should show in images, its expected images. Nothing"
        " changes until the person decides it, except a delegated trial within scope and budget."
        " For a changed trial name a testing thought with candidate.changes. Set candidate.consult"
        " to reserve this trial for the person. Check preview.scope and waiting. A decision"
        " of an experiment gives the experiment; one of the library (experiment_create) gives"
        " none.",
        ProposalIn,
        "propose",
    ),
    "experiment_create": Tool(
        "Make an experiment: new from a snapshot, or a variation of another experiment (it"
        " keeps that one's snapshot and starts from its plan). A decision of the library.",
        ExperimentInput,
        "decision",
    ),
    "plan_set": Tool(
        "Change items of an experiment's plan (goal, measure, limits, budget, what is left to"
        " the worker); the items not given stay as they are.",
        PlanSetIn,
        "decision",
    ),
    "trial_run": Tool(
        "Run a trial: its program (the whole training program, as the experiment's contract"
        " says), the trial it is compared with (none only for the first), what it aims at, and"
        " the seeds (one run each). The runs go in the line of work; each ends as scored with"
        " its evaluations on val_select and val_watch, or as failed, timeout and so on with the"
        " tail of its error.",
        TrialRunIn,
        "decision",
    ),
    "shelf_add": Tool(
        "Add a pretrained model to the shelf (definition 3, 4), a decision of the library. Fill"
        " every field from the model's own card or its library's metadata: how the box loads it,"
        " how each task uses it, its size, its published number and where it is said, and the"
        " code's and the weights' licence and where each is said (only licences that allow"
        " commercial use; never guess one). Decided, the app's machine fetches its weights and"
        " loads it in a box with no network; it is usable by plans only after that check.",
        ShelfEntry,
        "decision",
    ),
    "shelf_retire": Tool(
        "Take a model off the shelf, a decision of the library: no new plan names it; nothing"
        " of it is deleted and past experiments keep naming it.",
        ShelfRetireIn,
        "decision",
    ),
    "experiment_start": Tool(
        "Start the experiment, or let it go on after it stopped (read type experiment_status for why it"
        " stopped). Trials run only while it goes.",
        ExperimentIn,
        "decision",
    ),
    "experiment_stop": Tool(
        "Stop the experiment: its runs waiting or going stop, and no trial runs until it is"
        " started again.",
        ExperimentIn,
        "decision",
    ),
    "trial_stop": Tool(
        "Stop one trial: its runs waiting or going stop (their ends are told as stopped);"
        " the experiment goes on. Refused when none of its runs waits or goes.",
        TrialStopIn,
        "decision",
    ),
    "trial_adopt": Tool(
        "Adopt a trial: its best run on val_select by the scoring's metric has its test"
        " predictions scored once with the sealed labels, and the experiment ends. Once per"
        " experiment.",
        AdoptIn,
        "decision",
    ),
    "look": Tool(
        "Look at a figure the screen draws from the records (named by what it is about:"
        " plan_ the plan, trials_ across the trials, trial_ one trial, data_ the data; e.g."
        " plan_samples: the plan's samples as the model is to give them (plan: write id, image: sha), trials_map,"
        " trials_curve, trial_fit, trial_confusion, trial_by_class, trial_found, trial_thresholds, trial_mistakes,"
        " trial_expected: a trial proposal's expected images (proposal, or trial) as the base"
        " and the trial got them, data_classes, data_samples (training examples, optional label and image sha), data_same_look, data_suspects,"
        " trials_models,"
        " trial_structure, trial_program, trials_training, trials_usage, trials_by_class): its"
        " values with its axes' names, and for trial_mistakes and data_samples the images"
        " themselves on one sheet (also plan_samples and trial_expected), numbered in the values'"
        " order. Give what you look for in it (question, the person's language): the look is a"
        " line of your chat, and the person can open the figure on the right. Not a change of"
        " the records; no proposal.",
        LookIn,
        "write",
    ),
    "draft_write": Tool(
        "Before the experiment first starts: write its plan yourself, the items given (null"
        " decides an item as none). Ask for confirmation of your samples. A person can"
        " decide individual items by choosing a question's option. Deciding the first"
        " trial fixes the plan as a whole and keeps the source of each item."
        " Once it started, propose plan_set instead.",
        PlanWriteIn,
        "write",
    ),
    "thought_write": Tool(
        "Write a thought of this experiment (a hypothesis): the cause and effect you suppose,"
        " how it is checked, its state and, once checked, what the check showed, with the"
        " trials whose results you read for it. No number: a new thought; a number: that thought written again"
        " whole (its earlier writes stay as its history). Not a decision; no proposal. A trial"
        " that checks it names it (trial_run thought). For a next change use candidate. Its"
        " curve, if present, cites two measured steps from read(trial_facts) or read(figure, name=trials_curve, trial) for either trial."
        " For changed trials read trial_facts first and list those trials. Set state testing,"
        " declare all candidate.changes, and use candidate.consult only for a human trade-off."
        " candidate.checks can specify numerical conditions on score, counts or limits. For gain over the base on every seed, use paired_gain, gt, 0. Read"
        " trial_path.checks or trial_program review.checks after the run to see the measurements.",
        ThoughtWriteIn,
        "write",
    ),
    "note_write": Tool(
        "Leave a note for the other workers of this experiment (what you found that they"
        " should know). Not a change of the records; no proposal.",
        NoteIn,
        "write",
    ),
}
assert {n for n, t in GENERAL.items() if t.kind == "decision"} == set(DECISIONS), (
    "The decision tools are the decisions of actions.DECISIONS"
)
NEXT = {"read": ["read", "proposal_make"]}


def worker_reads(data):
    """What a worker reads: at most 100 of a set (its count says how many)."""
    if isinstance(data, list):
        return [worker_reads(v) for v in data]
    if not isinstance(data, dict):
        return data
    out = {k: worker_reads(v) for k, v in data.items()}
    if isinstance(out.get("items"), list):
        out["items"] = out["items"][:100]
    return out


def kept_in_place(path):
    if any(part in (".", "..") for part in path.split("?", 1)[0].split("/")):
        raise invalid("An id is not a path: no . or .. in it", path=path)
    return path


async def run_tool(name, args, request, write):
    """Run one AI tool. request/write call the HTTP API (write marks a save). Returns what it
    gave."""
    match name:
        case "read":
            # Conditions as the screen's query (true/false, ids as a comma list).
            params = {
                k: ",".join(v)
                if isinstance(v, list)
                else str(v).lower()
                if isinstance(v, bool)
                else str(v)
                for k, v in (args.where or {}).items()
            }
            one = f"/{quote(args.id, safe='')}" if args.id else ""
            if args.type == "experiment" and args.id:
                # An experiment's own facts are read in it.
                path, params = f"/v1/experiments/{args.id}/objects/experiment", {}
            elif args.experiment_id:
                path = f"/v1/experiments/{args.experiment_id}/objects/{args.type}{one}"
            else:
                path = f"/v1/objects/{args.type}{one}"
            data = worker_reads((await request("GET", path, params=params)).json())
            if args.type == "trial_changes" and params.get("image"):
                pair = data if args.id else data["items"][0]
                cells = comparison_cells(pair)
                if cells:
                    data["sheet"] = sheet_index(cells)
                    return Looked(data, cells)
            return data
        case "experiment_create":
            body = args.model_dump(mode="json")
            return (await write("POST", "/v1/experiments", json=body)).json()
        case "plan_set":
            path = f"/v1/experiments/{args.experiment_id}/plan"
            body = args.model_dump(
                mode="json", exclude={"experiment_id"}, exclude_none=True
            )
            return (await write("POST", path, json=body)).json()
        case "trial_run":
            path = f"/v1/experiments/{args.experiment_id}/trials"
            body = args.model_dump(mode="json", exclude={"experiment_id"})
            return (await write("POST", path, json=body)).json()
        case "experiment_start" | "experiment_stop":
            action = name.removeprefix("experiment_")
            path = f"/v1/experiments/{args.experiment_id}/{action}"
            return (await write("POST", path, json={})).json()
        case "trial_stop":
            path = f"/v1/experiments/{args.experiment_id}/trials/{args.trial}/stop"
            return (await write("POST", path, json={})).json()
        case "trial_adopt":
            path = f"/v1/experiments/{args.experiment_id}/adopt"
            return (await write("POST", path, json={"trial": args.trial})).json()
        case "shelf_add":
            body = args.model_dump(mode="json", exclude_none=True)
            return (await write("POST", "/v1/library/shelf", json=body)).json()
        case "shelf_retire":
            path = f"/v1/library/shelf/{args.name}/retire"
            return (await write("POST", path, json={"why": args.why})).json()
        case "look":
            base = f"/v1/experiments/{args.experiment_id}/figures"
            body = args.model_dump(
                mode="json", exclude={"experiment_id"}, exclude_none=True
            )
            made = (await write("POST", f"{base}/look", json=body)).json()
            cells = expected_cells(made["figure"])
            if cells and made["figure"].get("draw") == "expected":
                made["sheet"] = sheet_index(cells)
            return Looked(made, cells)
        case "thought_write":
            path = f"/v1/experiments/{args.experiment_id}/thoughts"
            body = args.model_dump(mode="json", exclude={"experiment_id"})
            return (await write("POST", path, json=body)).json()
        case "note_write":
            path = f"/v1/experiments/{args.experiment_id}/notes"
            return (await write("POST", path, json={"text": args.text})).json()
        case "draft_write":
            path = f"/v1/experiments/{args.experiment_id}/plan/draft"
            body = args.model_dump(
                mode="json", exclude={"experiment_id"}, exclude_unset=True
            )
            return (await write("POST", path, json=body)).json()
        case "proposal_make":
            path = (
                f"/v1/experiments/{args.experiment_id}/proposals"
                if args.experiment_id
                else "/v1/library/proposals"
            )
            body = args.model_dump(
                mode="json",
                exclude={"experiment_id"},
                exclude_unset=True,
                by_alias=True,
            )
            return (await write("POST", path, json=body)).json()
    raise ValueError("Unknown tool; call tools/list")
