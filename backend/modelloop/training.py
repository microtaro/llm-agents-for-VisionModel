"""A training run, a job of the line of work (definition 9): the trial's program in the box, the
server's evaluation of the model it exports, the checkpoints' predictions and the scores, written
as the run's end and evaluations. The steps of the earlier steps.py (_prepare and _execute) as one
job; the program, the box and the evaluation are runner.py's. Stopping the job kills what goes in
the box, and the run ends as stopped.
"""

import asyncio
import hashlib
import json
import logging
import os
import threading
from pathlib import Path

from . import (
    agent_chat,
    evalset,
    evaluate,
    experiments,
    models,
    plans,
    remote,
    runner,
    scorings,
    shelf,
    snapshot,
    tasks,
    trials,
    watch,
)
from .db import now
from .settings import read_settings

logger = logging.getLogger("modelloop.training")

# A box's inputs, made once in a shared folder (link_inputs): the training data, the evaluation
# images, and their mixed order.
INPUTS = ("data", "eval", evalset.INDEX)


def inputs_of(var, snap):
    made_of = json.dumps(
        {"snapshot": snap.id, "classes": snap.classes, "task": tasks.of(snap).KIND},
        sort_keys=True,
    )
    return Path(var) / "inputs" / hashlib.sha256(made_of.encode()).hexdigest()[:16]


def link_inputs(var, root, snap):
    root = Path(root)
    if evalset.written(root):
        return
    shared = inputs_of(var, snap)
    tasks.of(snap).write_box_data(shared, snap, seed=shared.name)
    root.mkdir(parents=True, exist_ok=True)
    for name in INPUTS:
        if not (root / name).is_symlink():
            (root / name).symlink_to(os.path.relpath(shared / name, root))


class Stop(threading.Event):
    """Set to end what goes in the box; status is how the run then ends: stopped (a person) or
    interrupted (the server closing). after: set to end the scoring of a stopped run's last
    checkpoint too (the server closing meanwhile)."""

    status = "stopped"

    def __init__(self):
        super().__init__()
        self.after = threading.Event()


class Training:
    """The runner of the line of work's training jobs (jobs.JobQueue)."""

    def __init__(self, db, var, backbones=None):
        """backbones: the names of the shelf's models whose weights a run's box gets; none
        given, every usable one (a test gives none at all: ())."""
        self.db, self.var = db, Path(var)
        self.backbones = backbones
        self.preparing = threading.Lock()
        self.jobs = None  # the line of work, set by the app

    async def run(self, job):
        """One run to its end; a stop (the job cancelled) kills the box and waits for it."""
        stop = Stop()
        going = asyncio.ensure_future(
            asyncio.to_thread(self.execute, job["run_id"], stop)
        )
        try:
            await asyncio.shield(going)
        except asyncio.CancelledError:
            # The app closing stopped it: said as when it stopped by a crash.
            stop.status = "interrupted" if self.jobs.closing else "stopped"
            stop.set()
            # A run a person stopped has its last checkpoint scored; the app closing meanwhile
            # ends that too.
            while not going.done():
                try:
                    await asyncio.shield(going)
                except asyncio.CancelledError:
                    stop.after.set()
            raise

    def stopped_waiting(self, run_id):
        """A run stopped before its job began: it ends as stopped, nothing having run."""
        self._end(trials.run_row(self.db, run_id), "stopped", None, {})

    def interrupted(self, restarted):
        """Runs the server stopped in the middle (their jobs were going when it ended; jobs.
        JobQueue.restarted): each ended as interrupted and told. A waiting run's job waits on."""
        for job in restarted:
            if job["kind"] == "run" and trials.run_end(self.db, job["run_id"]) is None:
                run = trials.run_row(self.db, job["run_id"])
                self._end(run, "interrupted", None, {}, error="the server stopped")

    # ---------- one run ----------

    def _snap(self, experiment_id):
        """The snapshot as the experiment's scoring sees it (scorings.Scored): the box's data,
        the evaluation and the scores all read its classes."""
        return scorings.view(
            snapshot.load(
                self.var,
                experiments.experiment_row(self.db, experiment_id)["snapshot_id"],
            ),
            scorings.of_experiment(self.db, experiment_id),
        )

    def _prepare(self, root, snap, experiment_id, stop=None, *, requested=None):
        with self.preparing:
            link_inputs(self.var, root, snap)
            (self.var / "torch").mkdir(parents=True, exist_ok=True)
            done = root / "box.json"
            had = json.loads(done.read_text())["weights"] if done.exists() else {}
            named = plans.models_named(plans.latest(self.db, experiment_id)["content"])
            found = [
                m
                for m in shelf.of_task(self.db, tasks.of(snap).KIND)
                if (not named or m["name"] in named)
                and (requested is None or m["name"] in requested)
                and m["name"] not in had
            ]
            if self.backbones is not None:
                found = [m for m in found if m["name"] in self.backbones]
            if done.exists() and not found:
                return
            preparing = root / "preparing.json"

            def on_model(name, index, count):
                preparing.write_text(
                    json.dumps(
                        {"model": name, "index": index, "count": count, "since": now()}
                    )
                )

            try:
                digests = (
                    models.fetch_weights(self.var, found, on_model, stop)
                    if found
                    else {}
                )
            finally:
                preparing.unlink(missing_ok=True)
            done.write_text(json.dumps({"weights": {**had, **digests}}))

    def _past_runs(self, trial):
        """The training side of the earlier trials' first runs, read-only in the box."""
        past = []
        for t in trials.trial_rows(self.db, trial["experiment_id"]):
            if t["number"] < trial["number"]:
                first = next(iter(trials.runs_of(self.db, t["id"])), None)
                if first is not None:
                    past.append((t["number"], first["out_dir"]))
        return past

    def _end(
        self, run, status, started_at, usage, error=None, problems=(), evaluations=()
    ):
        # How far it trained: a run that took no step is not counted in the budget (C12),
        # unless it was an untrained trial's (D17; trials.COUNTED).
        record = Path(run["out_dir"]) / "work" / "record"
        usage = {
            **usage,
            "steps": runner.steps_trained(record),
            **({"untrained": True} if runner.run_untrained(record) else {}),
        }
        with self.db.transaction():
            for split, scores, scoring, digest in evaluations:
                trials.add_evaluation(
                    self.db, run["id"], split, scores, scoring, digest
                )
            trials.end_run(
                self.db, run["id"], status, started_at, usage, error, problems
            )
            # A reserved run consumes the budget even while still in the queue. Only
            # the last run to end announces a stop to the person (H26).
            last = not trials.unfinished(self.db, run["experiment_id"])
            trial = trials.trial_by_id(self.db, run["trial_id"])
            scores = trials.evaluations_of(self.db, run["id"]).get("val_select")
            # The experiment's steward hears it in its latest chat (a run is no worker's job).
            agent_chat.add(
                self.db,
                run["experiment_id"],
                "steward",
                "note",
                "run_ended",
                data={
                    "note": "run_ended",
                    "trial": trial["number"],
                    "run": run["number"],
                    "status": status,
                    "scores": scores,
                    # A stopped run scored by its last checkpoint says which one.
                    "checkpoint": usage.get("from_checkpoint"),
                },
            )
        # Stopped by the server's rules (definition 11): said, so the person decides.
        from . import stops

        said = [
            r["code"]
            for r in stops.status(self.db, self.var, run["experiment_id"])["reasons"]
            if r["code"] in stops.RULES
        ]
        if last and said:
            agent_chat.add(
                self.db,
                run["experiment_id"],
                "steward",
                "note",
                "experiment_stopped",
                data={"note": "experiment_stopped", "reasons": said},
            )
        # However it ended, its end may make it the steward's turn: woken then (definition 9).
        from . import progress

        try:
            progress.run_ended(self.db, self.var, self.jobs, run)
        except Exception:
            # What follows a run's end never undoes it: said in the log, and the band still
            # says whose turn it is (progress.now).
            logger.exception("After a run's end")
        return status

    def execute(self, run_id, stop):
        """One run to its end, however it ends: what the server could not do itself (its data,
        a file) ends it as failed with the error, said in the log and raised to the job."""
        run = trials.run_row(self.db, run_id)
        started_at = now()
        try:
            # Where it runs: the plan's machine when it starts (definition 3, the place of a run).
            machine = remote.machine(plans.machine_of(self.db, run["experiment_id"]))
            return self._execute(run, started_at, stop, machine)
        except Exception as exc:
            logger.exception("A training run failed in the server")
            if trials.run_end(self.db, run_id) is None:
                self._end(
                    run, "failed", started_at, {}, error=str(exc) or type(exc).__name__
                )
            raise

    def _execute(self, run, started_at, stop, machine=None):
        """One run: the program, the server's evaluation, the scores, the records' check and the
        checkpoints' predictions, on machine when given (remote.machine; its copies are removed
        there when the run ends). Returns the status it ended with."""
        try:
            return self._on(run, started_at, stop, machine)
        finally:
            if machine is not None:
                remote.forget(machine, run["out_dir"])

    def _on(self, run, started_at, stop, machine):
        files = remote.files(
            machine
        )  # where the run's files are: its models on its machine
        db = self.db
        trial = trials.trial_by_id(db, run["trial_id"])
        settings = read_settings(db)
        seconds, threads = settings["run_seconds"], settings["run_threads"]
        root = experiments.root_of(self.var, run["experiment_id"])
        out = Path(run["out_dir"])
        snap = self._snap(run["experiment_id"])
        try:
            self._prepare(
                root,
                snap,
                run["experiment_id"],
                stop,
                requested=trials.preparation(db, trial),
            )
        except models.WeightsStopped:
            return self._end(run, stop.status, started_at, {})
        out.mkdir(parents=True)
        if not runner.imports_record(trial["program"]):
            return self._end(
                run,
                "no_records",
                started_at,
                {},
                error="not run: a program imports record and keeps its records",
            )
        if machine is not None:
            # The evaluation images on their way while it trains (H15): the watch and the
            # scoring read them there.
            remote.send_ahead(machine, root / "eval")
        # The server measures each epoch's model on val_watch beside the training (watch.py).
        watcher = watch.Watcher(
            self.var, root, out, snap, seconds, stop=stop, machine=machine
        )
        watcher.start()
        try:
            ran = runner.run_program(
                self.var,
                root,
                out,
                trial["program"],
                seconds,
                threads,
                run["seed"],
                self._past_runs(trial),
                stop=stop,
                machine=machine,
            )
        finally:
            watcher.looking.set()
        watcher.end(measure_rest=not ran["stopped"])
        usage = {
            # What it ran on and within (definition 3: a run's machine and time limit).
            "machine": {
                # this machine's name, torch and device, or the other machine's place and its
                # GPU: always which machine by name (definition 2, the app's place)
                **(
                    {"place": runner.machine_here()["name"], **runner.machine_here()}
                    if machine is None
                    else {
                        "place": machine["name"],
                        "device": "cuda" if machine.get("gpu") else "cpu",
                    }
                ),
                "threads": threads,
                "limit_seconds": seconds,
            },
            "wall_seconds": round(ran["wall"], 1),
            "cpu_seconds": ran["cpu"] and round(ran["cpu"], 1),
            "peak_mb": ran["peak_mb"] and round(ran["peak_mb"], 1),
            "exit_code": ran["exit"],
        }
        if ran["stopped"]:
            return self._stopped(
                run,
                root,
                out,
                snap,
                threads,
                seconds,
                started_at,
                usage,
                stop,
                machine,
                files,
            )
        model = out / "work" / "model.pt"
        if ran["timeout"] or ran["exit"] != 0 or not files.exists(model):
            status = (
                "timeout"
                if ran["timeout"]
                else "failed"
                if ran["exit"] != 0
                else "no_model"
            )
            runner.drop_checkpoints(out, files)
            return self._end(
                run,
                status,
                started_at,
                usage,
                error=runner.why(ran, out),
            )
        task = tasks.of(snap)
        classes = snap.class_ids
        items = evalset.items(root)
        ev = out / "eval"
        checked = runner.measure_model(
            self.var,
            root,
            out / "work" / "program.py",
            model,
            ev,
            threads,
            seconds,
            len(classes),
            task,
            stop=stop,
            machine=machine,
        )
        usage["eval_seconds"] = round(checked["wall"], 1)
        if checked["stopped"]:
            runner.drop_checkpoints(out, files)
            return self._end(run, stop.status, started_at, usage)
        if checked["timeout"] or checked["exit"] != 0:
            runner.drop_checkpoints(out, files)
            return self._end(
                run,
                "eval_failed",
                started_at,
                usage,
                error=runner.why(checked, ev),
            )
        scores = self._scores(out, ev, snap, task, items, model, usage, files)
        record = out / "work" / "record"
        broken = runner.check_records(
            record, len(snap.rows("train")), seed=run["seed"], files=files
        )
        problems = list(broken)
        if not broken and runner.checkpoint_files(record):
            ck = out / "checkpoints"
            # val_select only: the checkpoints' fit reads no other split (C10).
            rows = [i for i, (s, _) in enumerate(items) if s == "val_select"]
            done = task.predict_checkpoints(
                self.var,
                root,
                record,
                ck,
                rows,
                threads,
                seconds,
                snap,
                stop=stop,
                machine=machine,
            )
            usage["checkpoint_seconds"] = round(done["wall"], 1)
            if done["stopped"]:
                runner.drop_checkpoints(out, files)
                return self._end(run, stop.status, started_at, usage)
            if done["timeout"] or done["exit"] != 0:
                problems.append(
                    "the server could not predict with the checkpoints: "
                    + runner.why(done, ck, 3)
                )
            else:
                status_file = json.loads((ck / "out" / "checkpoints.json").read_text())
                problems += [
                    f"checkpoint {k}: {v}" for k, v in status_file["errors"].items()
                ]
        runner.drop_checkpoints(out, files)
        ended = "records_broken" if broken else "scored"
        return self._end(
            run,
            ended,
            started_at,
            usage,
            problems=problems,
            evaluations=self._kept(scores, snap),
        )

    @staticmethod
    def _kept(scores, snap):
        """A run's evaluations as _end keeps them: each split's scores with the scoring and the
        evaluator's version they were made by."""
        digest, key = evaluate.digest(), scorings.key_of(snap.scoring)
        return [(split, values, key, digest) for split, values in scores.items()]

    def _scores(self, out, ev, snap, task, items, model, usage, files):
        """An evaluated model's scores on val_select and val_watch; its test predictions kept for
        the final score, never scored here (definition 3: test is scored once), and its deployed
        measurements put in usage."""
        preds = task.predictions(out, items, snap)
        probe = json.loads((ev / "out" / "probe.json").read_text())
        with open(out / "pred_test.jsonl", "w") as f:
            f.writelines(json.dumps(p) + "\n" for p in preds["test"])
        usage |= {
            "latency_ms": round(probe["latency_ms"], 3),
            "memory_mb": round(probe["memory_mb"], 1),
            "measured_on": probe["measured_on"],
            "machine": {**usage["machine"], "spec": probe["spec"]},
            "materials": runner.materials_in(out, files),
        }
        sha, size = files.digest(model)
        usage |= {"model_sha256": sha, "model_bytes": size}
        if (at := files.where(model)) is not None:
            usage["model_at"] = at  # it stays on the machine it was made on (H6)
        return {
            split: task.score(
                preds[split], task.labels_of(snap, split), snap.class_ids, snap.scoring
            )
            for split in ("val_select", "val_watch")
        }

    def _stopped(
        self,
        run,
        root,
        out,
        snap,
        threads,
        seconds,
        started_at,
        usage,
        stop,
        machine,
        files,
    ):
        record = out / "work" / "record"
        kept = runner.last_checkpoint(record, files)
        if stop.status != "stopped" or kept is None:
            runner.drop_checkpoints(out, files)
            return self._end(run, stop.status, started_at, usage)
        model = record / kept["file"]
        task = tasks.of(snap)
        ev = out / "eval"
        checked = runner.measure_model(
            self.var,
            root,
            out / "work" / "program.py",
            model,
            ev,
            threads,
            seconds,
            len(snap.class_ids),
            task,
            stop=stop.after,
            machine=machine,
        )
        usage["eval_seconds"] = round(checked["wall"], 1)
        if checked["stopped"] or checked["timeout"] or checked["exit"] != 0:
            runner.drop_checkpoints(out, files)
            error = (
                None
                if checked["stopped"]
                else "the last checkpoint could not be scored: "
                + runner.why(checked, ev)
            )
            return self._end(run, "stopped", started_at, usage, error=error)
        usage["from_checkpoint"] = kept
        scores = self._scores(
            out, ev, snap, task, evalset.items(root), model, usage, files
        )
        runner.drop_checkpoints(out, files)
        return self._end(
            run, "stopped", started_at, usage, evaluations=self._kept(scores, snap)
        )
