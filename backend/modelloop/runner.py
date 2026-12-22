"""Running a written program in the box (definition 11, free-loop design §2-§4, §11): the program,
the server's evaluation of the model it keeps, and the predictions with its checkpoints. No
records here: what comes out is returned, and training.py records it. `stop` (a threading.Event)
set ends what goes in the box."""

import ast
import difflib
import functools
import json
import platform
from pathlib import Path

from . import box, remote

# The kinds of a change in how a run trains, as the box's record names them (boxrecord.KINDS),
# read from its source: importing it would bring Lightning into the server.
BOXRECORD = Path(__file__).with_name("boxrecord.py")  # the module `record` in the box
CHANGE_KINDS = next(
    ast.literal_eval(n.value)
    for n in ast.parse(BOXRECORD.read_text()).body
    if isinstance(n, ast.Assign) and getattr(n.targets[0], "id", None) == "KINDS"
)

BOXCKPT = Path(__file__).with_name("boxckpt.py")
# The run's model in the prediction boxes: the program's LightningModule with its kept weights.
BOXMODEL = Path(__file__).with_name("boxmodel.py")
BOXSTRUCTURE = Path(__file__).with_name("boxstructure.py")  # the layers, beside boxeval
WATCH_SECONDS = 30
# The materials a run keeps for later reading, by name: (path in the run's dir, version). record.*
# and checkpoints.* come from the program's records.
MATERIALS = {
    "program": ("work/program.py", 1),
    "stdout": ("stdout.log", 1),
    "stderr": ("stderr.log", 1),
    "model": ("work/model.pt", 1),
    "eval.logits": ("eval/out/logits.pt", 1),
    "eval.probs": ("eval/out/probs.pt", 1),
    # 3: with the model's layers (boxstructure.py).
    "eval.probe": ("eval/out/probe.json", 3),
    "record.log": ("work/record/log.jsonl", 1),
    "record.seen": ("work/record/seen.pt", 1),
    "checkpoints.train": ("checkpoints/out/train_logits.pt", 1),
    "checkpoints.val": ("checkpoints/out/val_logits.pt", 1),
    "checkpoints.status": ("checkpoints/out/checkpoints.json", 1),
}


def tail(path, lines=20):
    try:
        return "\n".join(Path(path).read_text(errors="replace").splitlines()[-lines:])
    except OSError:
        return ""


def why(ran, box_dir, lines=15):
    if ran["timeout"]:
        return f"timeout: cut at its limit of {ran['limit']} s"
    return tail(Path(box_dir) / "stderr.log", lines)


def imports_record(code):
    """Whether a program imports the records' module (a program that does not parse is run, and
    fails there with its own error)."""
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return True
    return any(
        (isinstance(n, ast.Import) and any(a.name == "record" for a in n.names))
        or (isinstance(n, ast.ImportFrom) and n.module == "record")
        for n in ast.walk(tree)
    )


DIFF_KINDS = {"+": "added", "-": "removed", " ": "same", "@": "hunk"}


def changes(base_code, code):
    """A program against the one it says it edited (the server's unified diff, 3 lines around each
    change): each line added, removed or the same, the hunks' heads, and how many lines changed.
    The one diff of programs: a proposal's preview and the program figure read it."""
    lines = [
        {
            "kind": DIFF_KINDS[line[0]],
            "text": line[1:] if line[0] in "+- " else line,
        }
        for line in list(
            difflib.unified_diff(
                base_code.splitlines(), code.splitlines(), lineterm="", n=3
            )
        )[2:]  # without the file headers
    ]
    return {
        "changed_lines": sum(
            1 for line in lines if line["kind"] in ("added", "removed")
        ),
        "lines": lines,
    }


def past_mounts(past_runs):
    """The training side of earlier runs for the box at /runs/NN (read-only). past_runs:
    [(trial number, the run's dir)]."""
    mounts = []
    for number, out in past_runs:
        out = Path(out)
        for host, inside in (
            (out / "work" / "program.py", "program.py"),
            (out / "work" / "record", "record"),
            (out / "checkpoints" / "out" / "train_logits.pt", "train_logits.pt"),
        ):
            if host.exists():
                mounts.append((host, f"/runs/{number:02d}/{inside}"))
    return mounts


@functools.cache
def machine_here():
    """What the model side can use now: this machine's name, the device a run trains on and
    torch's version. No GPU is said as none, never stood in for (GET /v1/runtime and each run's
    usage). Read once. The name says where a run ran when the app is moved (definition 2)."""
    import torch

    return {
        "name": platform.node(),
        "torch": torch.__version__,
        "cuda": torch.cuda.is_available(),
        "device": "cuda" if torch.cuda.is_available() else "cpu",
    }


def run_program(
    var,
    root,
    out,
    code,
    seconds,
    threads,
    seed,
    past_runs=(),
    stop_after=None,
    stop=None,
    machine=None,
):
    """The program in the box, in out/work, with this run's seed (env SEED); on machine when
    given (remote.machine), told its accelerator (env ACCELERATOR: gpu there, else cpu). {"exit", "timeout",
    "wall", "cpu", "peak_mb"}."""
    work = Path(out) / "work"
    work.mkdir(parents=True)
    (work / "program.py").write_text(code)
    env = {
        "OMP_NUM_THREADS": threads,
        "TORCH_HOME": "/data/torch",
        "HF_HOME": "/data/torch/hf",  # timm's weights (models.py); nothing is downloaded
        "HF_HUB_OFFLINE": 1,
        "TIME_LIMIT_SECONDS": seconds,
        "SEED": seed,  # the run's seed: a trial's runs differ only by it
        "PYTHONUNBUFFERED": 1,
        "PYTHONPATH": "/helper",
        "RECORD_WATCH_SECONDS": WATCH_SECONDS,
        "ACCELERATOR": accelerator(machine),
    }
    if stop_after:
        env["RECORD_STOP_AFTER_STEPS"] = stop_after
    return box.run(
        ["/venv/bin/python", "/work/program.py"],
        out,
        seconds,
        ro=[
            (Path(root) / "data", "/data"),
            (Path(var) / "torch", "/data/torch"),
            (BOXRECORD, "/helper/record.py"),
            *past_mounts(past_runs),
        ],
        rw=[(work, "/work")],
        env=env,
        stop=stop,
        machine=machine,
    )


def accelerator(machine):
    if machine is None:
        return "gpu" if machine_here()["cuda"] else "cpu"
    return "gpu" if machine.get("gpu") else "cpu"


def predicting(var, program, machine=None):
    """What every prediction box has besides its own (definition 3): the run's program (loaded
    without training it), the record module it imports, the loader of its kept model and the
    pretrained weights its module may load when it is made; nothing is downloaded; and the
    machine's accelerator for predicting every image (H8). (ro, env)."""
    return (
        [
            (program, "/program.py"),
            (BOXMODEL, "/boxmodel.py"),
            (BOXRECORD, "/helper/record.py"),
            (Path(var) / "torch", "/data/torch"),
        ],
        {
            "TORCH_HOME": "/data/torch",
            "HF_HOME": "/data/torch/hf",
            "HF_HUB_OFFLINE": 1,
            "PYTHONPATH": "/helper",
            "ACCELERATOR": accelerator(machine),
        },
    )


def measure_model(
    var,
    root,
    program,
    model,
    ev,
    threads,
    seconds,
    n_classes,
    task,
    stop=None,
    machine=None,
):
    ev = Path(ev)
    (ev / "out").mkdir(parents=True)
    ro, env = predicting(var, program, machine)
    return box.run(
        [
            "/venv/bin/python",
            "/boxeval.py",
            "/model.pt",
            "/eval/images.pt",
            "/out",
            str(threads),
            *task.eval_args(root, n_classes),
        ],
        ev,
        seconds,
        ro=[
            *ro,
            (model, "/model.pt"),
            (Path(root) / "eval", "/eval"),
            (task.BOXEVAL, "/boxeval.py"),
            (BOXSTRUCTURE, "/boxstructure.py"),
        ],
        rw=[(ev / "out", "/out")],
        env={**env, "OMP_NUM_THREADS": threads},
        stop=stop,
        machine=machine,
    )


def watch_model(
    var,
    root,
    program,
    model,
    ev,
    rows,
    threads,
    seconds,
    n_classes,
    task,
    stop=None,
    machine=None,
):
    """The server's prediction of the evaluation images at rows (val_watch) with the model kept
    at an epoch's end, by the same box script as the final evaluation (the task's BOXEVAL) told to
    predict only those (WATCH_ROWS), measuring nothing else; into ev/out."""
    ev = Path(ev)
    (ev / "out").mkdir(parents=True)
    (ev / "out" / "rows.json").write_text(json.dumps(rows))
    ro, env = predicting(var, program, machine)
    return box.run(
        [
            "/venv/bin/python",
            "/boxeval.py",
            "/model.pt",
            "/eval/images.pt",
            "/out",
            str(threads),
            *task.eval_args(root, n_classes),
        ],
        ev,
        seconds,
        ro=[
            *ro,
            (model, "/model.pt"),
            (Path(root) / "eval", "/eval"),
            (task.BOXEVAL, "/boxeval.py"),
            (BOXSTRUCTURE, "/boxstructure.py"),
        ],
        rw=[(ev / "out", "/out")],
        env={**env, "OMP_NUM_THREADS": threads, "WATCH_ROWS": "/out/rows.json"},
        stop=stop,
        machine=machine,
    )


def predict_checkpoint_boxes(
    var,
    root,
    record,
    ck,
    rows,
    train_rows,
    threads,
    seconds,
    script,
    args,
    stop=None,
    machine=None,
):
    ck = Path(ck)
    (ck / "out").mkdir(parents=True)
    (ck / "out" / "rows.json").write_text(json.dumps(rows))
    (ck / "out" / "train_rows.json").write_text(json.dumps(train_rows))
    ro, env = predicting(var, Path(record).parent / "program.py", machine)
    return box.run(
        [
            "/venv/bin/python",
            "/boxeval.py",
            "-",  # no model: the checkpoints are the models
            "/eval/images.pt",
            "/out",
            str(threads),
            *args,
        ],
        ck,
        seconds,
        ro=[
            *ro,
            (record, "/record"),
            (Path(root) / "data" / "train.pt", "/data/train.pt"),
            (Path(root) / "eval", "/eval"),
            (script, "/boxeval.py"),
            (BOXSTRUCTURE, "/boxstructure.py"),
        ],
        rw=[(ck / "out", "/out")],
        env={
            **env,
            "OMP_NUM_THREADS": threads,
            "CHECKPOINTS": "/record",
            "TRAIN": "/data/train.pt",
            "TRAIN_ROWS": "/out/train_rows.json",
            "WATCH_ROWS": "/out/rows.json",
        },
        stop=stop,
        machine=machine,
    )


def predict_checkpoints(
    var, root, record, ck, rows, threads, seconds, n_classes, stop=None, machine=None
):
    """The server's predictions with a run's checkpoints in the box (boxckpt.py), into ck/out:
    every training image and the evaluation images at `rows` (never test)."""
    ck = Path(ck)
    (ck / "out").mkdir(parents=True)
    (ck / "out" / "rows.json").write_text(json.dumps(rows))
    ro, env = predicting(var, Path(record).parent / "program.py", machine)
    return box.run(
        [
            "/venv/bin/python",
            "/boxckpt.py",
            "/record",
            "/data/train.pt",
            "/eval/images.pt",
            "/out/rows.json",
            "/out",
            str(threads),
            str(n_classes),
        ],
        ck,
        seconds,
        ro=[
            *ro,
            (record, "/record"),
            (Path(root) / "data" / "train.pt", "/data/train.pt"),
            (Path(root) / "eval", "/eval"),
            (BOXCKPT, "/boxckpt.py"),
        ],
        rw=[(ck / "out", "/out")],
        env={**env, "OMP_NUM_THREADS": threads},
        stop=stop,
        machine=machine,
    )


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _indices(v, n):
    return (
        isinstance(v, list)
        and all(
            isinstance(i, int) and not isinstance(i, bool) and 0 <= i < n for i in v
        )
        and len(set(v)) == len(v)
    )


def steps_trained(record):
    log = Path(record) / "log.jsonl"
    if not log.is_file():
        return 0
    steps = 0
    for line in log.read_text().splitlines():
        try:
            steps += json.loads(line).get("type") == "step"
        except json.JSONDecodeError:
            break  # a line being written as it stopped
    return steps


def untrained(start):
    return bool(start) and start.get("epochs") == 0


def run_untrained(record):
    """untrained, of the records in the folder record (False with none)."""
    log = Path(record) / "log.jsonl"
    if not log.is_file():
        return False
    for line in log.read_text().splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            break
        if row.get("type") == "start":
            return untrained(row)
    return False


def check_records(record, n_train, *, seed=None, whole=True, files=None):
    """What a run's records lack or break, [] when good. The records are written by the box's
    record.Record, the Lightning callback the program gives its Trainer (boxrecord.py). seed: the
    run's own, which the program must give it (the program was given it as env SEED). whole: a
    run that finished (two checkpoints at least); otherwise a try cut off after its first
    batches. That they are there and well formed can be checked; that they are true cannot."""
    record = Path(record)
    if not (record / "log.jsonl").is_file():
        return [
            (
                "no records: the program did not give record.Record(...) to its Lightning"
                " Trainer's callbacks, or the training never started"
            )
        ]
    rows, problems = [], []
    for n, line in enumerate((record / "log.jsonl").read_text().splitlines(), 1):
        try:
            rows.append(json.loads(line))
        except ValueError:
            problems.append(f"line {n} of record/log.jsonl is not JSON")
    starts = [r for r in rows if r.get("type") == "start"]
    steps = [r for r in rows if r.get("type") == "step"]
    ckpts = [r for r in rows if r.get("type") == "checkpoint"]
    # An untrained trial uses no image and keeps no checkpoint; it must take no step either.
    still = len(starts) == 1 and untrained(starts[0])
    if len(starts) != 1:
        problems.append(f"the training started {len(starts)} times, not once")
    else:
        used, held = starts[0].get("used"), starts[0].get("holdout")
        if not _is_number(starts[0].get("seed")):
            problems.append("record.Record: seed is not a number")
        elif seed is not None and starts[0]["seed"] != seed:
            problems.append(
                f"record.Record: seed {starts[0]['seed']} is not this run's seed {seed}"
                " (env SEED)"
            )
        if not (_indices(used, n_train) and (used or still)):
            problems.append(
                f"record.Record: used is not distinct indices in [0, {n_train})"
            )
        elif not _indices(held, n_train):
            problems.append(
                f"record.Record: holdout is not distinct indices in [0, {n_train})"
            )
        elif set(used) & set(held):
            problems.append("record.Record: used and holdout overlap")
    if still:
        if steps or ckpts:
            problems.append("the start says 0 epochs, and yet it trained")
        return problems
    if not steps:
        problems.append("no batch was trained")
    for i, r in enumerate(steps, 1):
        lr = r.get("lr")
        if not _is_number(r.get("loss")):
            problems.append(
                f"batch {i}: training_step returned no loss (return the loss, or"
                " {'loss': loss})"
            )
            break
        if not (
            all(_is_number(r.get(k)) for k in ("step", "seen"))
            and isinstance(lr, dict)
            and lr
            and all(map(_is_number, lr.values()))
        ):
            problems.append(
                f"batch {i}: the update, images seen or learning rates are broken"
            )
            break
    for r in rows:
        if r.get("type") == "change" and r.get("kind") not in CHANGE_KINDS:
            problems.append(
                f"a change's kind {r.get('kind')!r} is not one of {CHANGE_KINDS}"
            )
            break
    least = 2 if whole else 1
    if len(ckpts) < least:
        problems.append(f"{len(ckpts)} checkpoints were kept, not at least {least}")
    elif ckpts[0].get("after_steps") != 0:
        problems.append("the first checkpoint was not kept before the first batch")
    files = files or remote.Here()
    missing = [
        r.get("file") for r in ckpts if not files.exists(record / str(r.get("file")))
    ]
    if missing:
        problems.append(f"checkpoint files are missing: {missing}")
    return problems


def epoch(seen, used):
    """The pass over the images a program learns from that it is at: the images it has seen over
    how many it said it uses (record.Record's used); None when it named none."""
    return seen / used if used and seen is not None else None


def last_checkpoint(record, files=None):
    """A run's last checkpoint kept after it began training, whose file is still there, as its
    records say: {"file", "after_steps", "epoch"}; None when there is none (the run stopped
    before it kept one after a step)."""
    record = Path(record)
    log = record / "log.jsonl"
    if not log.is_file():
        return None
    rows = []
    for line in log.read_text().splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            break  # a line being written as it stopped
    start = next((x for x in rows if x.get("type") == "start"), None)
    used = len(start["used"]) if start and isinstance(start.get("used"), list) else 0
    steps = [x for x in rows if x.get("type") == "step"]
    kept = [
        x
        for x in rows
        if x.get("type") == "checkpoint"
        and isinstance(x.get("after_steps"), int)
        and x["after_steps"] > 0
        and (files or remote.Here()).exists(record / str(x.get("file")))
    ]
    if not kept:
        return None
    last = kept[-1]
    n = last["after_steps"]
    seen = steps[n - 1].get("seen") if n <= len(steps) else None
    return {"file": last["file"], "after_steps": n, "epoch": epoch(seen, used)}


def drop_checkpoints(out, files=None):
    """The checkpoints' and the epochs' weights are temporary, whatever became of the run; what
    the server predicted with them is kept. files: where they are (remote.files)."""
    (files or remote.Here()).drop(Path(out) / "work" / "record", ("ckpt-*", "epoch-*"))


def checkpoint_files(record):
    """The checkpoints a run's records say it kept (their files may be on the machine it ran
    on)."""
    log = Path(record) / "log.jsonl"
    if not log.is_file():
        return []
    rows = []
    for line in log.read_text().splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            break
    return [r["file"] for r in rows if r.get("type") == "checkpoint" and r.get("file")]


def materials_in(out, files=None):
    """The materials a run's dir holds now (files: where they are, remote.files)."""
    files = files or remote.Here()
    entries = []
    for name, (path, version) in MATERIALS.items():
        found = files.digest(Path(out) / path)
        if found is not None:
            sha, size = found
            entries.append(
                {
                    "name": name,
                    "version": version,
                    "path": path,
                    "bytes": size,
                    "sha256": sha,
                    **(
                        {"at": at}
                        if (at := files.where(Path(out) / path)) and name == "model"
                        else {}
                    ),
                }
            )
    return entries
