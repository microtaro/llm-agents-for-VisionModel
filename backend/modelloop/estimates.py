import asyncio
import json
import logging
import statistics

from . import box, models, plans, remote, runner, shelf, snapshot, system
from .db import now
from .experiments import experiment_row
from .jobs import active_jobs
from .settings import read_settings

logger = logging.getLogger("modelloop.estimates")

KIND = "measure"  # the job that measures a model (jobs.GROUPS: with the runs, on their machine)
BATCH = 4  # the images of one prediction
REPEATS = 3  # the timed predictions after the one that warms
# The estimate is said for this many epochs: the trials' programs decide theirs, the first when
# the steward writes it.
EPOCHS = 10
TRAINING = 3
# What a run predicts besides its training, as training.py and boxrecord.py do it: the server's
# val_watch at each epoch's end (watch.py); its evaluation of val_select, val_watch and test once
# (evalset.SPLITS); and each checkpoint the record keeps (boxrecord.MAX_CHECKPOINTS at most)
# predicting the training images it used and held out (500 each at most) and val_select (C10).
CHECKPOINTS = 8
FIT_IMAGES = 1000


def _code(m):
    """The box's program: the model loaded and timed on the machine's accelerator; its last line
    the measure as JSON."""
    return f"""import json, os, time
import torch, torchvision, timm, transformers, diffusers
device = "cuda" if os.environ["ACCELERATOR"] == "gpu" else "cpu"
started = time.perf_counter()
model = {models.load_line(m)}
model = model.eval().to(device)
loaded = time.perf_counter() - started
x = torch.rand({BATCH}, 3, {m["px"]}, {m["px"]}, device=device)
passes = []
with torch.inference_mode():
    for _ in range({REPEATS + 1}):
        if device == "cuda":
            torch.cuda.synchronize()
        at = time.perf_counter()
        {models.predict_line(m)}
        if device == "cuda":
            torch.cuda.synchronize()
        passes.append(time.perf_counter() - at)
print(json.dumps({{"device": device, "load_seconds": loaded, "passes": passes[1:]}}))
"""


def _last(db, model, machine):
    return db.one(
        "SELECT * FROM measures WHERE model=? AND machine=? ORDER BY id DESC LIMIT 1",
        (model, machine),
    )


def _going(db, experiment_id):
    """The measures asked for at the experiment and not ended: {model: job}."""
    return {
        j["subject"]: j for j in active_jobs(db, experiment_id) if j["kind"] == KIND
    }


def ask(db, jobs, experiment_id):
    """After the plan is written: each model it names that has no measure on its machine and none
    going is measured (a job measure). A model whose prediction a forward does not time is not
    (models.predict_line). The jobs asked for."""
    if not system.MODEL_EXECUTION:
        return []
    where = plans.machine_of(db, experiment_id)
    going = _going(db, experiment_id)
    asked = []
    for name in plans.models_named(plans.latest(db, experiment_id)["content"]):
        m = shelf.entry(db, name)
        if models.predict_line(m) is None or _last(db, name, where) or name in going:
            continue
        asked.append(jobs.enqueue(experiment_id, None, KIND, name, subject=name)["id"])
    return asked


def recheck(db, jobs, restarted):
    """The measures the server stopped in the middle asked for again."""
    for job in restarted:
        if job["kind"] == KIND:
            ask(db, jobs, job["experiment_id"])


class Measurer:
    """The job measure: the model's weights fetched on the app's machine, then the box on the
    plan's machine (when it is another, the job waits until it is reached: jobs.where). A measure
    that fails is kept with why, said where the estimate is, and not asked for again."""

    def __init__(self, db, var):
        self.db, self.var = db, var

    async def run(self, job):
        await asyncio.to_thread(self._measure, job)

    def _measure(self, job):
        name, where = job["subject"], plans.machine_of(self.db, job["experiment_id"])
        if _last(self.db, name, where):
            return
        m = shelf.entry(self.db, name)
        settings = read_settings(self.db)
        out = self.var / "cache" / "measures" / f"{name}@{where}"
        out.mkdir(parents=True, exist_ok=True)
        found, error = None, None
        try:
            machine = remote.machine(where)
            models.fetch_weights(self.var, [m])
            ran = box.run(
                ["/venv/bin/python", "-c", _code(m)],
                out,
                settings["run_seconds"],
                ro=[(self.var / "torch", "/data/torch")],
                env={
                    "OMP_NUM_THREADS": settings["run_threads"],
                    "TORCH_HOME": "/data/torch",
                    "HF_HOME": "/data/torch/hf",
                    "HF_HUB_OFFLINE": 1,
                    "ACCELERATOR": runner.accelerator(machine),
                },
                machine=machine,
            )
            if ran["timeout"] or ran["exit"] != 0:
                error = runner.why(ran, out, 3)
            else:
                found = json.loads(
                    (out / "stdout.log").read_text().strip().splitlines()[-1]
                )
        except Exception as exc:  # noqa: BLE001  a failed measure is kept with why, said
            logger.warning("Measuring %s on %s failed: %s", name, where, exc)
            error = str(exc) or type(exc).__name__
        with self.db.transaction():
            self.db.execute(
                "INSERT INTO measures(model, machine, device, px, batch, load_seconds,"
                " passes_json, error, job_id, measured_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
                (
                    name,
                    where,
                    found and found["device"],
                    m["px"],
                    BATCH,
                    found and found["load_seconds"],
                    found and json.dumps(found["passes"]),
                    error and error[-500:],
                    job["id"],
                    now(),
                ),
            )


def _parts(counts, image, load):
    """A run's seconds by part, at EPOCHS epochs, from one image's prediction seconds and the
    loading of the model (each box of the run loads it: the training, each epoch's watch, the
    evaluation and the checkpoints')."""
    kept = min(EPOCHS, CHECKPOINTS)
    parts = {
        "training": counts["train"] * EPOCHS * TRAINING * image,
        "watch": counts["val_watch"] * EPOCHS * image,
        "evaluation": (counts["val_select"] + counts["val_watch"] + counts["test"])
        * image,
        "checkpoints": kept
        * (min(counts["train"], FIT_IMAGES) + counts["val_select"])
        * image,
        "loading": (EPOCHS + 3) * load,
    }
    return {k: round(v, 1) for k, v in parts.items()}


def of(db, var, experiment_id):
    """The estimate now: the snapshot's counts, and for each model the plan names, its measure on
    the plan's machine (or why there is none) and what a run takes at EPOCHS epochs, by part and in
    all, and the budget's runs at that."""
    content = plans.latest(db, experiment_id)["content"]
    where = plans.machine_of(db, experiment_id)
    row = experiment_row(db, experiment_id)
    counts = snapshot.load(var, row["snapshot_id"]).meta["counts"]
    runs = (content.get("budget") or {}).get("runs")
    going = _going(db, experiment_id)
    out = []
    for name in plans.models_named(content):
        item = {"model": name}
        found = _last(db, name, where)
        if models.predict_line(shelf.entry(db, name)) is None:
            item["state"] = "cannot"
        elif found is None:
            # Asked for and waiting (with why: the machine, its slots) or going; none: never
            # asked (a plan of a copy written before measures were).
            job = going.get(name)
            item["state"] = job["state"] if job else "none"
            item["wait_reason"] = job["wait_reason"] if job else None
        elif found["error"]:
            item.update(state="failed", error=found["error"], at=found["measured_at"])
        else:
            passes = json.loads(found["passes_json"])
            image = statistics.mean(passes) / found["batch"]
            parts = _parts(counts, image, found["load_seconds"])
            run = round(sum(parts.values()), 1)
            item.update(
                state="measured",
                device=found["device"],
                px=found["px"],
                batch=found["batch"],
                repeats=len(passes),
                at=found["measured_at"],
                image_seconds=round(image, 4),
                load_seconds=round(found["load_seconds"], 1),
                parts=parts,
                run_seconds=run,
                budget_hours=round(run * runs / 3600, 2) if runs else None,
            )
        out.append(item)
    return {
        "machine": where,
        "counts": counts,
        "epochs": EPOCHS,
        "training_factor": TRAINING,
        "budget": content.get("budget"),
        "models": out,
    }
