import json
import shutil
import threading
from pathlib import Path

from . import evalset, remote, runner, tasks

FILE = "watch.jsonl"
EVERY = 2.0  # seconds between looks at the records
THREADS = 2  # the measuring box's threads, beside the training's


def _records(out):
    """The records' lines so far (a line still being written is left for the next look)."""
    log = Path(out) / "work" / "record" / "log.jsonl"
    if not log.is_file():
        return []
    rows = []
    for line in log.read_text().splitlines():
        try:
            rows.append(json.loads(line))
        except json.JSONDecodeError:
            break
    return rows


def points(out):
    """The watch points kept for a run so far, by epoch (each its val_watch task metrics, or the
    error that kept it from being measured)."""
    path = Path(out) / FILE
    if not path.is_file():
        return []
    return [json.loads(line) for line in path.read_text().splitlines() if line]


class Watcher(threading.Thread):
    """Looks at a run's records while it trains and measures each epoch's export once."""

    def __init__(self, var, root, out, snap, seconds, stop=None, machine=None):
        super().__init__(daemon=True)
        self.var, self.root, self.out = Path(var), Path(root), Path(out)
        self.snap, self.stop, self.machine = snap, stop, machine
        self.seconds = seconds  # the run's limit, which each watch box has
        self.files = remote.files(machine)
        self.task = tasks.of(snap)
        items = evalset.items(root)
        self.rows = [i for i, (split, _) in enumerate(items) if split == "val_watch"]
        self.shas = [items[i][1] for i in self.rows]
        self.labels = self.task.labels_of(snap, "val_watch")
        self.looking = threading.Event()
        self.measured = set()

    def run(self):
        while not self.looking.wait(EVERY):
            self.measure_new()

    def end(self, measure_rest):
        """The program ended: stop looking, then measure the epochs not measured yet (none
        when the run was stopped)."""
        self.looking.set()
        self.join()
        if measure_rest:
            self.measure_new()

    def measure_new(self):
        for row in _records(self.out):
            if row.get("type") == "epoch" and row["epoch"] not in self.measured:
                self.measured.add(row["epoch"])
                self._measure(row)

    def _measure(self, row):
        record = self.out / "work" / "record"
        model = record / row["file"]
        point = {"epoch": row["epoch"], "after_steps": row["after_steps"]}
        ev = self.out / f"watch-{row['epoch']:03d}"
        done = runner.watch_model(
            self.var,
            self.root,
            self.out / "work" / "program.py",
            model,
            ev,
            self.rows,
            THREADS,
            self.seconds,
            len(self.snap.class_ids),
            self.task,
            stop=self.stop,
            machine=self.machine,
        )
        if done["stopped"]:
            return
        if done["timeout"] or done["exit"] != 0:
            point["error"] = runner.why(done, ev, 3)
        else:
            preds = self.task.watched(ev / "out", self.shas, self.snap)
            point["val_watch"] = self.task.score(
                preds, self.labels, self.snap.class_ids, self.snap.scoring
            )["task"]
        with open(self.out / FILE, "a") as f:
            f.write(json.dumps(point) + "\n")
        self.files.drop(model.parent, (model.name,))
        shutil.rmtree(ev, ignore_errors=True)
