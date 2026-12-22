import atexit
import json
import math
import os
import time
from pathlib import Path

import lightning as L
import torch
from lightning.pytorch.callbacks import BaseFinetuning

DIR = Path("/work/record")
MODEL = Path("/work/model.pt")
MAX_CHECKPOINTS = 8
# The server's trial of a program (definition 11): it ends after this many batches.
STOP_AFTER = int(os.environ.get("RECORD_STOP_AFTER_STEPS", "0"))
# The least seconds between two epochs' models kept (the server's: runner.WATCH_SECONDS).
WATCH_SECONDS = float(os.environ.get("RECORD_WATCH_SECONDS", "30"))
# The run is killed after this many seconds; the training stops before, to leave time to keep the
# model.
TIME_LIMIT = float(os.environ.get("TIME_LIMIT_SECONDS", "0"))
# What a change is (definition 3): the callback finds the first five itself; the program says
# the others with change().
KINDS = (
    "freeze",
    "unfreeze",
    "param_groups",
    "optimizer",
    "schedule",
    "training_images",
    "sampling",
    "augmentation",
    "other",
)
LONGEST = 200  # characters of a said value kept
_began = time.monotonic()
_batches = (
    0  # the step rows written so far: where a change, a checkpoint or an epoch is
)
_update = 0  # Lightning's global_step: the optimizer updates so far
_seen = {"ids": [], "logits": [], "calls": []}


def _plain(value):
    return value.tolist() if hasattr(value, "tolist") else str(value)  # tensors, numpy


def _write(row_type, **fields):
    DIR.mkdir(parents=True, exist_ok=True)
    with open(DIR / "log.jsonl", "a") as f:  # each line reaches the file at once
        f.write(json.dumps({"type": row_type, **fields}, default=_plain) + "\n")


def _ints(values):
    return [int(v) for v in (values.tolist() if hasattr(values, "tolist") else values)]


def _said(value):
    """A value the program said, kept short: numbers and short lists as they are, else text."""
    if isinstance(value, (bool, int, float)) or value is None:
        return value
    if isinstance(value, (list, tuple)) and len(value) <= 16:
        return [_said(v) for v in value]
    return str(value)[:LONGEST]


def _plain_values(value):
    """Whether a saved hyperparameter is a plain value (numbers, text, lists and dicts of them):
    the prediction box makes the module from them and loads them without running code."""
    try:
        json.dumps(value)
    except (TypeError, ValueError):
        return False
    return True


def _learnt(model):
    """The names of the model's parameters that learn now (requires_grad), each name of a shared
    one."""
    return {
        n for n, p in model.named_parameters(remove_duplicate=False) if p.requires_grad
    }


def _weights(model, learnt):
    buffers = {n for n, _ in model.named_buffers(remove_duplicate=False)}
    return {k: v for k, v in model.state_dict().items() if k in learnt or k in buffers}


def _keep(model, path, learnt):
    """The model as it is now (class, hyperparameters, the weights that learnt) into path; how
    long it took."""
    began = time.monotonic()
    hparams = dict(getattr(model, "hparams", {}) or {})
    if not _plain_values(hparams):
        raise ValueError(
            "record: the LightningModule's saved hyperparameters must be plain values (numbers,"
            f" text, lists, dicts): {sorted(hparams)}"
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "class": type(model).__name__,
            "hparams": hparams,
            "state_dict": _weights(model, learnt),
        },
        path,
    )
    return time.monotonic() - began


def _groups(trainer):
    """Each optimizer's param groups by name: the group's own "name", else pg1, pg2...; with two
    optimizers or more, prefixed by the optimizer's number."""
    many = len(trainer.optimizers) > 1
    out = []
    for j, opt in enumerate(trainer.optimizers, 1):
        for i, g in enumerate(opt.param_groups, 1):
            name = str(g.get("name") or f"pg{i}")
            out.append((f"o{j}/{name}" if many else name, g))
    return out


def _lrs(trainer):
    return {name: float(g["lr"]) for name, g in _groups(trainer)}


def _optimizers(trainer):
    return [
        {
            "class": type(opt).__name__,
            "groups": [
                {
                    "name": name,
                    "lr": float(g.get("initial_lr", g["lr"])),
                    "weight_decay": g.get("weight_decay"),
                    "params": sum(p.numel() for p in g["params"]),
                }
                for name, g in _groups(trainer)
                if any(g is h for h in opt.param_groups)
            ],
        }
        for opt in trainer.optimizers
    ]


def _schedulers(trainer):
    out = []
    for config in trainer.lr_scheduler_configs:
        s = config.scheduler
        settings = {
            k: v
            for k, v in s.state_dict().items()
            if not k.startswith("_")
            and k not in ("base_lrs", "last_epoch", "_last_lr")
            and isinstance(v, (bool, int, float, str))
        }
        out.append(
            {
                "class": type(s).__name__,
                "parts": [type(p).__name__ for p in getattr(s, "_schedulers", [])],
                "interval": config.interval,
                "frequency": config.frequency,
                "settings": settings,
            }
        )
    return out


def _optimizer_text(trainer):
    """The optimizer and its schedule in a few words, made from Lightning's values (the plan's
    changeable item "optimizer", compared between trials)."""
    words = []
    for o in _optimizers(trainer):
        groups = ", ".join(f"{g['name']} {g['lr']:.3g}" for g in o["groups"])
        words.append(f"{o['class']} ({groups})")
    for s in _schedulers(trainer):
        parts = f"[{', '.join(s['parts'])}]" if s["parts"] else ""
        words.append(f"{s['class']}{parts} per {s['interval']}")
    return "; ".join(words) or "none"


def _images(dataset):
    """Which images a dataset holds, as far as it says: its size, and for a Subset or a dataset
    with ids, which."""
    if dataset is None:
        return None
    try:
        n = len(dataset)
    except TypeError:
        return None
    ids = getattr(dataset, "indices", None)
    if ids is None:
        ids = getattr(dataset, "ids", None)
    which = hash(tuple(_ints(ids))) if ids is not None else None
    return {"n": n, "which": which, "class": type(dataset).__name__}


def _state(trainer, pl_module):
    """What the run learns with now, from Lightning's values."""
    data = trainer.train_dataloader
    return {
        "trainable": {
            name: sum(p.numel() for p in m.parameters() if p.requires_grad)
            for name, m in pl_module.named_children()
        },
        "total": {
            name: sum(p.numel() for p in m.parameters())
            for name, m in pl_module.named_children()
        },
        "groups": [name for name, _ in _groups(trainer)],
        "optimizers": [(id(o), type(o).__name__) for o in trainer.optimizers],
        "schedulers": [
            (id(c.scheduler), type(c.scheduler).__name__)
            for c in trainer.lr_scheduler_configs
        ],
        "images": _images(getattr(data, "dataset", None)),
    }


def _by(trainer, kind):
    """What made a change the callback found: the finetuning callbacks for the layers, the
    datamodule for the images, else the program."""
    if kind in ("freeze", "unfreeze", "param_groups"):
        tuners = [
            type(c).__name__ for c in trainer.callbacks if isinstance(c, BaseFinetuning)
        ]
        if tuners:
            return ", ".join(tuners)
    if kind == "training_images" and trainer.datamodule is not None:
        return type(trainer.datamodule).__name__
    return "program"


def _found(trainer, was, now):
    """The changes between two states, each as {kind, target, before, after}."""
    out = []
    for name, after in now["trainable"].items():
        before = was["trainable"].get(name, 0)
        if before != after:
            kind = "unfreeze" if after > before else "freeze"
            out.append({"kind": kind, "target": name, "before": before, "after": after})
    if was["groups"] != now["groups"]:
        out.append(
            {
                "kind": "param_groups",
                "target": "optimizer",
                "before": was["groups"],
                "after": now["groups"],
            }
        )
    for kind in ("optimizers", "schedulers"):
        if [i for i, _ in was[kind]] != [i for i, _ in now[kind]]:
            out.append(
                {
                    "kind": "optimizer" if kind == "optimizers" else "schedule",
                    "target": kind[:-1],
                    "before": [n for _, n in was[kind]],
                    "after": [n for _, n in now[kind]],
                }
            )
    a, b = was["images"], now["images"]
    if a and b and (a["n"], a["which"]) != (b["n"], b["which"]):
        out.append(
            {
                "kind": "training_images",
                "target": b["class"],
                "before": a["n"],
                "after": b["n"],
            }
        )
    return out


def _loss(outputs):
    """The loss training_step returned (a tensor, or a dict with "loss"); None when it gave none."""
    if isinstance(outputs, dict):
        outputs = outputs.get("loss")
    if isinstance(outputs, torch.Tensor) and outputs.numel() == 1:
        return float(outputs.detach())
    return float(outputs) if isinstance(outputs, (int, float)) else None


def _size(batch):
    """How many images a batch holds: a tensor's first dimension, or that of a tuple's, list's or
    dict's first part (a list of images counts its items)."""
    if isinstance(batch, torch.Tensor):
        return len(batch)
    if isinstance(batch, dict):
        batch = list(batch.values())
    if isinstance(batch, (list, tuple)) and batch:
        first = batch[0]
        return (
            len(first) if isinstance(first, (torch.Tensor, list, tuple)) else len(batch)
        )
    return 0


class Record(L.Callback):
    """The records of the run, from the Trainer it is given to; the model kept is its
    LightningModule."""

    def __init__(
        self,
        seed,
        used,
        holdout=(),
        backbone=None,
        input_size=None,
        augmentation=None,
    ):
        super().__init__()
        self.said = {
            "seed": seed,
            "used": _ints(used),
            "holdout": _ints(holdout),
            "backbone": _said(backbone),
            "input_size": _said(input_size),
            "augmentation": _said(augmentation),
        }
        self.seen = 0
        self.checkpoints = 0
        self.every = 1
        self.kept_at = time.monotonic()
        self.longest = 0.0  # the longest keeping of the model so far, in seconds
        self.state = None
        self.learnt = set()  # the parameters that learnt at some time (_weights)
        self.started = False  # the training started (on_train_start)

    def _keep(self, pl_module, path):
        self.learnt |= _learnt(pl_module)
        self.longest = max(self.longest, _keep(pl_module, path, self.learnt))

    def _checkpoint(self, pl_module):
        if self.checkpoints >= MAX_CHECKPOINTS:
            return
        self.checkpoints += 1
        name = f"ckpt-{self.checkpoints:02d}.pt"
        self._keep(pl_module, DIR / name)
        _write("checkpoint", file=name, after_steps=_batches)

    def on_train_start(self, trainer, pl_module):
        global _update
        _at_the_top(pl_module)
        self.started = True
        _update = trainer.global_step
        epochs = (
            trainer.max_epochs
            if trainer.max_epochs and trainer.max_epochs > 0
            else None
        )
        self.every = max(1, math.ceil(epochs / (MAX_CHECKPOINTS - 1))) if epochs else 1
        _write(
            "start",
            **self.said,
            epochs=epochs,
            optimizer=_optimizer_text(trainer),
            optimizers=_optimizers(trainer),
            schedulers=_schedulers(trainer),
            callbacks=[type(c).__name__ for c in trainer.callbacks],
        )
        self._checkpoint(pl_module)
        self.state = _state(trainer, pl_module)

    def on_train_batch_start(self, trainer, pl_module, batch, batch_idx):
        now = _state(trainer, pl_module)
        for c in _found(trainer, self.state, now):
            _write(
                "change",
                **c,
                via=_by(trainer, c["kind"]),
                why=None,
                after_steps=_batches,
            )
        self.state = now

    def on_train_batch_end(self, trainer, pl_module, outputs, batch, batch_idx):
        global _batches, _update
        self.learnt |= _learnt(pl_module)
        _batches += 1
        _update = trainer.global_step
        self.seen += _size(batch)
        _write(
            "step",
            step=trainer.global_step,
            seen=self.seen,
            lr=_lrs(trainer),
            loss=_loss(outputs),
        )
        if STOP_AFTER and _batches >= STOP_AFTER:
            trainer.should_stop = True
        elif TIME_LIMIT and not trainer.should_stop:
            left = TIME_LIMIT - (time.monotonic() - _began)
            if left < max(30.0, 3 * self.longest + 10):
                trainer.should_stop = True
                _write(
                    "stop",
                    why="time",
                    left_seconds=round(left, 1),
                    after_steps=_batches,
                )

    def on_train_epoch_end(self, trainer, pl_module):
        if STOP_AFTER:
            return  # the server's trial of a program needs none
        epoch = trainer.current_epoch + 1
        last = trainer.max_epochs is not None and epoch >= trainer.max_epochs
        if epoch % self.every == 0 or last or trainer.should_stop:
            self._checkpoint(pl_module)
        if time.monotonic() - self.kept_at >= WATCH_SECONDS:
            name = f"epoch-{epoch:03d}.pt"
            self._keep(pl_module, DIR / name)
            self.kept_at = time.monotonic()
            _write("epoch", epoch=epoch, file=name, after_steps=_batches)

    def on_train_end(self, trainer, pl_module):
        if not STOP_AFTER:
            self._keep(pl_module, MODEL)

    def on_fit_end(self, trainer, pl_module):
        """An untrained fit, as the program asked (max_epochs or max_steps 0; Lightning calls no
        on_train_start then): its start, with 0 epochs, and the model as its __init__ made it."""
        if self.started or not (trainer.max_epochs == 0 or trainer.max_steps == 0):
            return
        _at_the_top(pl_module)
        _write(
            "start",
            **self.said,
            epochs=0,
            optimizer=None,
            optimizers=[],
            schedulers=[],
            callbacks=[type(c).__name__ for c in trainer.callbacks],
        )
        if not STOP_AFTER:
            self._keep(pl_module, MODEL)


def _at_the_top(pl_module):
    kind = type(pl_module)
    if kind.__module__ != "__main__" or "." in kind.__qualname__:
        raise ValueError(
            "record: the LightningModule must be a class defined at the top of the program"
            " (the server loads it by its name to predict)"
        )


def change(kind, target, before, after, why=None):
    """A change in how the run trains that Lightning cannot show (the augmentation, how images
    are drawn, anything else): its kind (one of KINDS), what it is in (target), the value before
    and after, and, if you like, why. Kept at the batch it is called after."""
    if kind not in KINDS:
        raise ValueError(f"record.change: kind {kind!r} is not one of {KINDS}")
    _write(
        "change",
        kind=kind,
        target=_said(target),
        before=_said(before),
        after=_said(after),
        via="program",
        why=None if why is None else str(why)[:LONGEST],
        after_steps=_batches,
    )


def seen(ids, logits, aug=None):
    """Optional, as often as you like: the outputs the model gave for training images as it
    trained on them (indices into /data/train.pt, logits [B, classes]) and their augmentation."""
    ids = torch.as_tensor(ids).reshape(-1).long()
    logits = logits.detach().float().cpu()
    if len(ids) != len(logits):
        raise ValueError(f"record.seen: {len(ids)} ids for {len(logits)} logits")
    _seen["ids"].append(ids)
    _seen["logits"].append(logits)
    _seen["calls"].append(
        {"step": _update, "aug": None if aug is None else str(aug), "n": len(ids)}
    )


@atexit.register
def _save():
    if _seen["calls"]:
        DIR.mkdir(parents=True, exist_ok=True)
        torch.save(
            {
                "ids": torch.cat(_seen["ids"]),
                "logits": torch.cat(_seen["logits"]),
                "calls": _seen["calls"],
            },
            DIR / "seen.pt",
        )
