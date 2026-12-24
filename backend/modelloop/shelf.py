import asyncio
import json
import logging
import re
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, Request
from pydantic import Field, model_validator

from . import actions, box, decisions, models
from .db import encoded, now
from .decisions import by_of
from .errors import ApiError, Model, not_found

logger = logging.getLogger("modelloop.shelf")
router = APIRouter(prefix="/v1")

SEED = Path(__file__).with_name("shelf_seed.json")
STATES = ("checking", "usable", "failed", "retired")
# How a task may use a model (definition 3: the shelf is a task's).
ROLES = {
    "classification": ("classifier",),
    "detection": ("backbone", "detector"),
    "segmentation": ("backbone", "segmenter"),
    # Definition 17: a classifier's features as they are, or an encoder with its decoder.
    "features": ("encoder", "autoencoder"),
    # Definition 18: a model that reads text (a detector and a recognizer of text lines, or a
    # vision-language model that writes out the text it sees), loaded with its processor.
    "ocr": ("reader",),
}
BANNED = re.compile(
    r"\bAGPL|\bGPL-?3|\bGPLv3|non-?commercial|\bCC[- ]BY[- ]NC|research[- ]only",
    re.IGNORECASE,
)
CHECK_SECONDS = 900  # fetching and loading one model, at most


class Note(Model):
    """A model's explanation for a person choosing it, in both of the app's languages (the app is
    bilingual throughout: it is to be published as open source)."""

    ja: str = Field(min_length=5, max_length=400, description="In Japanese.")
    en: str = Field(min_length=5, max_length=400, description="In English.")


class ShelfEntry(Model):
    """A model of the shelf (definition 3): how a program loads it, how each task uses it, its
    size, its published number and where it is said, and its licence and where that is said."""

    name: str = Field(
        pattern=r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$",
        description="The model's name as its library names it (torchvision and timm: the"
        " model's own name; transformers: a short name of your own).",
    )
    library: Literal["torchvision", "timm", "transformers", "diffusers"] = Field(
        description="The library the box loads it with. Another library is a new dependency,"
        " for a person to add, not a shelf entry."
    )
    weights: str | None = Field(
        None,
        description="torchvision only: its weights' name, as COCO_V1 or IMAGENET1K_V2.",
    )
    repo: str | None = Field(
        None,
        description="transformers and diffusers: the Hugging Face repo, as"
        " PekingU/rtdetr_v2_r18vd.",
    )
    subfolder: str | None = Field(
        None,
        pattern=r"^[A-Za-z0-9_-]{1,80}$",
        description="diffusers: the repo's folder that holds the model alone, as vae (only"
        " its config.json and diffusion_pytorch_model.safetensors are fetched).",
    )
    class_name: str | None = Field(
        None,
        pattern=r"^[A-Za-z][A-Za-z0-9_]{0,80}$",
        description="transformers and diffusers: the class that loads it, as"
        " RTDetrV2ForObjectDetection or AutoencoderKLQwenImage.",
    )
    uses: dict[str, str] = Field(
        description="How each task uses it: classification as a classifier; detection as a"
        " backbone or a detector; segmentation as a backbone or a segmenter; features as an"
        " encoder (its features as they are) or an autoencoder (an encoder with its decoder);"
        " ocr as a reader (it reads text: a text detector or recognizer, or a vision-language"
        " model)."
    )
    params_m: float = Field(gt=0, le=10000, description="Parameters, in millions.")
    score: float = Field(description="The weights' published number.")
    score_of: Literal[tuple(models.SCORE_OF)] = Field(
        description="What the number is: " + ", ".join(models.SCORE_OF) + "."
    )
    px: int = Field(
        gt=0, le=4096, description="The image size the number is measured at."
    )
    source: str = Field(
        min_length=5,
        max_length=500,
        description="Where the weights and the number come from (a URL or the library's"
        " metadata).",
    )
    license: str = Field(
        min_length=5,
        max_length=500,
        description="The code's and the weights' licence and where each is said (a URL): only"
        " licences that allow commercial use.",
    )
    note: Note = Field(
        description="One or two sentences for a person choosing among the shelf's models (the"
        " plan's candidates): what it is (its family, its year when it helps) and what it is"
        " good or weak at, from its card and paper; no number the other fields already give"
        " beyond one that makes the point. Japanese and English, the same meaning."
    )

    @model_validator(mode="after")
    def _whole(self):
        need = {
            "torchvision": ("weights",),
            "transformers": ("repo", "class_name"),
            "diffusers": ("repo", "class_name"),
            "timm": (),
        }[self.library]
        missing = [k for k in need if not getattr(self, k)]
        if missing:
            raise ValueError(f"a {self.library} model needs {', '.join(missing)}")
        if not self.uses:
            raise ValueError("a model is used by at least one task")
        for task, role in self.uses.items():
            if role not in ROLES.get(task, ()):
                raise ValueError(
                    f"{task} cannot use a model as {role!r}: "
                    + ", ".join(f"{t}: {'/'.join(r)}" for t, r in ROLES.items())
                )
        if BANNED.search(self.license):
            raise ValueError(
                "its licence does not allow commercial use; only such models are on the shelf"
            )
        return self


class RetireInput(Model):
    why: str | None = Field(None, max_length=500, description="Why it is taken off.")


def seed(db):
    if db.one("SELECT count(*) FROM shelf_models")[0]:
        return
    with db.transaction():
        for m in json.loads(SEED.read_text()):
            entry = ShelfEntry.model_validate(m)
            _insert(db, entry, "system", None)
            _state(db, entry.name, "usable", "system", None, "the app's first shelf")


def _insert(db, entry, by, decision_id):
    db.execute(
        "INSERT INTO shelf_models(name, entry_json, added_by, decision_id, added_at)"
        " VALUES(?,?,?,?,?)",
        (
            entry.name,
            encoded(entry.model_dump(exclude_none=True)),
            by,
            decision_id,
            now(),
        ),
    )


def _state(db, name, state, by, decision_id, why=None):
    db.execute(
        "INSERT INTO shelf_states(name, state, why, by_actor, decision_id, at)"
        " VALUES(?,?,?,?,?,?)",
        (name, state, why, by, decision_id, now()),
    )


def entries(db):
    """Every model of the shelf with its state now, in the order added."""
    rows = db.execute(
        "SELECT m.name, m.entry_json, m.added_by, m.added_at,"
        " (SELECT state FROM shelf_states s WHERE s.name = m.name ORDER BY id DESC LIMIT 1),"
        " (SELECT why FROM shelf_states s WHERE s.name = m.name ORDER BY id DESC LIMIT 1)"
        " FROM shelf_models m ORDER BY m.rowid"
    )
    return [
        {
            **json.loads(r[1]),
            "state": r[4],
            "why": r[5],
            "added_by": r[2],
            "added_at": r[3],
        }
        for r in rows
    ]


def entry(db, name):
    found = next((m for m in entries(db) if m["name"] == name), None)
    if found is None:
        raise not_found("Shelf model")
    return found


def usable(db):
    """The models a plan may name and whose weights a run's box gets."""
    return [m for m in entries(db) if m["state"] == "usable"]


def of_task(db, kind):
    """The task's shelf: its usable models, each with how the task uses it (as)."""
    return [{**m, "as": m["uses"][kind]} for m in usable(db) if kind in m["uses"]]


def add(db, jobs, body: ShelfEntry, by):
    """A model added by a person's decision (shelf_add): checking until the app's machine has
    fetched its weights and a box has loaded them."""
    if db.one("SELECT 1 FROM shelf_models WHERE name=?", (body.name,)):
        raise ApiError(409, "shelf_has_it", f"{body.name} is on the shelf already")
    with db.transaction():
        decision_id = decisions.record(
            db, None, "shelf_add", body.model_dump(exclude_none=True), by
        )
        _insert(db, body, by.who, decision_id)
        _state(db, body.name, "checking", by.who, decision_id)
    jobs.enqueue(None, None, "shelf_check", f"check {body.name}", subject=body.name)
    return entry(db, body.name)


def retire(db, name, body: RetireInput, by):
    """A model taken off by a person's decision (shelf_retire): no new plan names it; nothing of
    it is deleted."""
    now_state = entry(db, name)["state"]
    if now_state == "retired":
        raise ApiError(409, "shelf_retired", f"{name} is off the shelf already")
    with db.transaction():
        decision_id = decisions.record(
            db, None, "shelf_retire", {"name": name, "why": body.why}, by
        )
        _state(db, name, "retired", by.who, decision_id, body.why)
    return entry(db, name)


class Checker:

    def __init__(self, db, var):
        self.db, self.var = db, Path(var)

    async def run(self, job):
        name = job["subject"]
        try:
            measured = await asyncio.to_thread(self._check, entry(self.db, name))
        except Exception as exc:  # noqa: BLE001  a failed check is the model's state, said
            logger.warning("Checking %s failed: %s", name, exc)
            with self.db.transaction():
                _state(self.db, name, "failed", "server", None, str(exc)[-500:])
            return
        with self.db.transaction():
            _state(self.db, name, "usable", "server", None, measured)

    def _check(self, m):
        models.fetch_weights(self.var, [m])
        out = self.var / "cache" / "shelf-checks" / m["name"]
        out.mkdir(parents=True, exist_ok=True)
        # A reader works only with its processor (its tokenizer and preprocessing): it is loaded
        # too (definition 18).
        reader = "reader" in m["uses"].values()
        code = (
            "import torch, torchvision, timm, transformers, diffusers\n"
            f"m = {models.load_line(m)}\n"
            + (
                f'transformers.AutoProcessor.from_pretrained("{m["repo"]}")\n'
                if reader
                else ""
            )
            + "print(round(sum(p.numel() for p in m.parameters()) / 1e6, 1))\n"
        )
        ran = box.run(
            ["/venv/bin/python", "-c", code],
            out,
            CHECK_SECONDS,
            ro=[(self.var / "torch", "/data/torch")],
            env={
                "TORCH_HOME": "/data/torch",
                "HF_HOME": "/data/torch/hf",
                "HF_HUB_OFFLINE": 1,
            },
        )
        if ran["timeout"] or ran["exit"] != 0:
            tail = (out / "stderr.log").read_text()[-400:]
            raise RuntimeError(f"the box could not load it with no network: {tail}")
        what = "it and its processor" if reader else "it"
        return f"loaded {what} with no network, {(out / 'stdout.log').read_text().strip()}M parameters"


def recheck(db, jobs, restarted):
    """Checks the server stopped in the middle are queued again (their models stay checking)."""
    for job in restarted:
        if job["kind"] == "shelf_check":
            jobs.enqueue(
                None, None, "shelf_check", job["title"], subject=job["subject"]
            )


@router.post("/library/shelf", status_code=201)
def add_route(request: Request, body: ShelfEntry):
    actions.require_available("shelf_add")
    return add(request.app.state.db, request.app.state.jobs, body, by_of(request))


@router.post("/library/shelf/{name}/retire")
def retire_route(request: Request, name: str, body: RetireInput | None = None):
    return retire(request.app.state.db, name, body or RetireInput(), by_of(request))
