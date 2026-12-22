"""What is particular to reading values (definition 18): the box's data, the program's contract,
turning the values read into scores, and where the score is lost. There are no places: within an
image and a field the values read are matched with the true ones by their text alone
(evaluate.value_hits; annotation's data model 16.1). The fields are the snapshot's classes, so a
field's value is shown where a class's is. The names are the task type's (tasks.NAMES)."""

import json
from pathlib import Path

import numpy
import torch
from PIL import Image

from . import detection, evalset, evaluate, models, runner, shelf, snapshot

FORM = snapshot.VALUES
KIND = "ocr"
METRICS = ("value_f1", "min_field_f1")
# Watched beside the main metric only: lower is better, so never the one trials are compared by.
WATCHED = ("cer", "count_error")
SCORING = {}
FIGURES = {
    "data": ("data_classes", "data_samples", "data_same_look"),
    "results": (
        "trials_map",
        "trials_usage",
        "trials_curve",
        "trials_training",
        "trial_fit",
        "trial_by_class",
        "trials_by_class",
        "trial_mistakes",
    ),
}
COUNTED = "values"
CLASS_AXIS = "field"
PER_CLASS = ("per_field_f1", "f1")
FIT_METRIC = "value_f1"  # what a checkpoint is measured by on the training images
BOXEVAL = Path(__file__).with_name("boxeval_ocr.py")


def contract(db):
    """The task's contract, with the shelf as it is now (shelf.of_task)."""
    return f"""\
The problem is reading the values printed on the objects in images: each image holds one or more
objects (medicine boxes, shipping cartons, parts packages and so on), each with values in fields (a
LOT number, an expiry date, a tracking number, a weight...). There are no places: image by image
and field by field, the server compares the values read with the true values as two collections
(which object a value is on is not compared), after making both the same way (Unicode NFKC, white
space taken out, letters in upper case). The metrics: value_f1, 2 x the values right / (the values
read + the true values) over every image and field, and min_field_f1, the lowest field's F1 (of the
fields with a true value). Watched beside them, lower is better: cer, the character error rate (in
each image and field the values read are paired with the true ones at the fewest edits, a value
left unpaired all wrong; errors / true characters), and count_error, the mean of each image's
|objects read - true objects|. You write complete training programs, one per trial. The server
runs your program in a sandbox, takes the one model it exports, reads held-out validation images
with that model, measures the model, and scores it. Everything inside the program is your choice:
the models, pretrained weights or not, how a model is asked (a prompt) and how its text is turned
into fields, the training recipe, and so on. The server measures the model on one image on the
machine the run is on: its GPU when it has one, else its CPU with the app's training threads
(latency_ms: the median of up to 20 runs after 3 to warm up, stopping after 10 s of them), and the
memory it takes (memory_mb: on a GPU the growth of its allocated memory, on a CPU of the process's
peak RSS), with the machine's spec. A model over a limit does not count, however good its metric.

The sandbox
- {models.PACKAGES}.
  No other packages and no internet. OMP_NUM_THREADS is set to the app's training threads.
- /data/train.pt: torch.load gives {{"images": [uint8 [3, H, W] RGB], "objects": [[{{field: text}}]],
  "fields": [names]}}, one entry per image: its objects, each a dict of its values by field name.
  There are no validation labels: to choose settings inside your program, split train.
- Pretrained weights are cached for these models (TORCH_HOME and HF_HOME are set; nothing is
  downloaded): readers of text (a text detector and a recognizer, or a vision-language model that
  writes out the text it sees), each with its processor (transformers.AutoProcessor.from_pretrained
  of the same repo: its preprocessing, tokenizer and chat template). Each line gives the parameters
  and the weights' published number, each measured its own way (not comparable with each other):
{models.weights_text(shelf.of_task(db, KIND))}
{models.LIMITS}

Every trial's program trains a model: its LightningModule with the weights the record keeps
(below). The server reads each image alone with its predict_step(batch, batch_idx): batch is a
list of one image, float [3, H, W] = pixels / 255 (RGB) at its own size; return a list with one
entry for it, the list of its objects, each a dict {{field: text}} of the values read (fields of
/data/train.pt's fields only; a value not read is left out). Your program's own predictions are
not used.

{models.TRAINING}
After the run, the server reads the training images and the validation images with each checkpoint
(the value_f1 on the images used and those held out says learning too little from too much), then
deletes the checkpoints. A program that does not import record is not run, and a model whose
records are missing or broken ({models.RECORDS}) does not count, however
good.

Past runs, read-only for any program: /runs/NN (NN = a trial's number, two digits) holds its
program.py and record/ (log.jsonl, one JSON object per line with its "type").
"""


def _objects(label, names):
    """A label's values as the objects the box is given: [{field name: text}], in their order. Two
    fields of one object put together by a scoring cannot both be given, so that is refused."""
    objects = {}
    for v in label["objects"]:
        one = objects.setdefault(v["object"], {})
        name = names[v["label_id"]]
        if name in one:
            raise snapshot.DataError(
                f"one object has two values of {name}: the scoring puts two of its fields together"
            )
        one[name] = v["text"]
    return [objects[k] for k in sorted(objects)]


def write_box_data(root, snap, seed):
    """The box's data, once: the training images with their objects' values, the fields' names,
    and the evaluation images of every split mixed in one order without labels (the order is kept
    outside the box). Each image is read at its own size (boxeval_ocr.py)."""
    root = Path(root)
    if evalset.written(root):
        return
    (root / "data" / "torch").mkdir(parents=True)  # the mount point of the weights
    (root / "eval").mkdir()
    names = {c["label_id"]: c["name"] for c in snap.classes}
    fields = [c["name"] for c in snap.classes]
    train = snap.rows("train")
    torch.save(
        {
            "images": [snapshot.picture(snap.dir, r["sha256"]) for r in train],
            "objects": [_objects(r["label"], names) for r in train],
            "fields": fields,
        },
        root / "data" / "train.pt",
    )
    items = evalset.order(snap, seed)
    torch.save(
        [snapshot.picture(snap.dir, sha) for _, sha in items],
        root / "eval" / "images.pt",
    )
    (root / "eval" / "fields.json").write_text(json.dumps(fields, ensure_ascii=False))
    evalset.keep(root, items)


def eval_args(root, n_classes):
    """What boxeval_ocr.py is told beyond the model, the images, the out dir and the threads: the
    fields' names, in the classes' order."""
    return ["/eval/fields.json"]


def data_counts(rows, names):
    """A split's values by field and its objects, as the worker and the person see the data."""
    counts, objects = {}, 0
    for r in rows:
        values = r["label"]["objects"]
        objects += len({v["object"] for v in values})
        for v in values:
            counts[names[v["label_id"]]] = counts.get(names[v["label_id"]], 0) + 1
    return {"values_by_field": counts, "objects": objects}


def labels_of(snap, split):
    return {r["sha256"]: r["label"] for r in snap.rows(split)}


def _read(path, shas):
    """The values the evaluation box wrote (values.json), the images in shas' order."""
    found = json.loads(Path(path).read_text())
    return [{"sha256": sha, **p} for sha, p in zip(shas, found, strict=True)]


def predictions(out, items, snap):
    """The run's values read by split, from what the server read in the box."""
    preds = {s: [] for s in evalset.SPLITS}
    found = _read(Path(out) / "eval" / "out" / "values.json", [sha for _, sha in items])
    for (split, _), p in zip(items, found, strict=True):
        preds[split].append(p)
    return preds


def score(preds, labels, classes, scoring):
    return evaluate.evaluate_values(preds, labels, classes)


def final_score(labels, predictions, classes, scoring):
    """test's score from the labels final_eval.py reads."""
    return score(predictions, labels, classes, scoring)


def watched(out, shas, snap):
    """An epoch's watch values (watch.py), the images in shas' order."""
    return _read(Path(out) / "values.json", shas)


def put_together(preds, to, k):
    """Values of the run's fields as another scoring's fields (to: the run's field index to the
    other's; k unused, the values keep their texts and objects)."""
    return [
        {**p, "values": [[to[int(i)], t, o] for i, t, o in p["values"]]} for p in preds
    ]


def guesses(out, items, snap):
    """val_select's values of a run by image, for comparing runs image by image."""
    return {p["sha256"]: p for p in predictions(out, items, snap)["val_select"]}


def paired(a, b, labels, classes, metric, scoring, reps=300):
    """Trial a minus trial b in the metric: the difference of their runs' means on val_select,
    with a 95% interval from resampling at once the images and each trial's runs (as
    detection.paired). a, b: each run's values ({sha256: prediction}). Each image is matched
    once (evaluate.value_hits) and every resample scored by the evaluator from those."""
    shas = sorted(labels)
    hits_a = [evaluate.value_hits([run[s] for s in shas], labels, classes) for run in a]
    hits_b = [evaluate.value_hits([run[s] for s in shas], labels, classes) for run in b]

    def value(hits, chosen):
        return evaluate.values_task([hits[s] for s in chosen], classes)[0][metric]

    def mean(values):
        return sum(values) / len(values)

    whole = mean([value(h, shas) for h in hits_a]) - mean(
        [value(h, shas) for h in hits_b]
    )
    rng = numpy.random.default_rng(0)
    diffs = []
    for _ in range(reps):
        chosen = [shas[i] for i in rng.integers(0, len(shas), len(shas))]
        runs_a = rng.integers(0, len(hits_a), len(hits_a))
        runs_b = rng.integers(0, len(hits_b), len(hits_b))
        try:
            va = mean([value(hits_a[k], chosen) for k in runs_a])
            vb = mean([value(hits_b[k], chosen) for k in runs_b])
        except evaluate.EvalError:  # a resample with no true value
            continue
        diffs.append(va - vb)
    diffs.sort()
    lo, hi = diffs[int(0.025 * len(diffs))], diffs[int(0.975 * len(diffs)) - 1]
    return {
        "diff": round(whole, 4),
        "interval95": [round(lo, 4), round(hi, 4)],
        "beyond_error": lo > 0 or hi < 0,
        "runs": [len(a), len(b)],
    }


def loss_facts(task, form, classes, names, metric, scoring):
    """Where the metric is lost, field by field, as facts: (key, item, text, values, values), the
    largest first. `gain` is the most the metric comes back if that field were read right."""
    fields, f1 = form["fields"], form["per_field_f1"]
    total = {k: sum(fields[c][k] for c in classes) for k in ("right", "read", "true")}
    lost = 1 - task[metric]
    lowest = min(f1.values())
    out = []
    for c, name in zip(classes, names, strict=True):
        if c not in f1:  # no true value of it here
            continue
        n = fields[c]
        if metric == "value_f1":
            right = total["right"] + n["true"] - n["right"]
            read = total["read"] - n["read"] + n["true"]
            gain = 2 * right / (read + total["true"]) - task[metric]
        else:  # min_field_f1: only the lowest field moves it
            gain = 1 - f1[c] if f1[c] == lowest else 0.0
        missed, extra = n["true"] - n["right"], n["read"] - n["right"]
        out.append(
            (
                f"field.{name}",
                f"{name} の失点",
                (
                    f"{name} F1 {f1[c]:.4f}（正解の値 {n['true']}、読めなかった {missed}、"
                    f"余計な読み {extra}、文字の誤り {n['char_errors']}/{n['chars']}）。"
                    f"全部読めると最大 +{gain:.4f}"
                ),
                n["true"],
                {
                    "field": name,
                    "f1": f1[c],
                    "wrong": missed,
                    "extra": extra,
                    "gain": gain,
                    "share": gain / lost if lost > 0 else 0.0,
                },
            )
        )
    out.sort(key=lambda f: -f[4]["gain"])
    return out


def _differences(p, label, classes, names):
    """One image's true values not read and values read that are not true, as (field, text) in
    the fields' order (the values compared as evaluate.normal makes them)."""
    missed, extra = [], []
    for c in classes:
        read = [t for i, t, _ in p["values"] if classes[int(i)] == c]
        true = [v["text"] for v in label["objects"] if v["label_id"] == c]
        for mine, other, into in ((true, read, missed), (read, true, extra)):
            left = [evaluate.normal(t) for t in other]
            for t in mine:
                if evaluate.normal(t) in left:
                    left.remove(evaluate.normal(t))
                else:
                    into.append((names[c], t))
    return missed, extra


def mistaken(out, items, snap, limit=24, start=0, label=None):
    """val_select's images with a value wrong, the most values missed and extra first, from the
    start-th on (of one field when named): for a person only. total: how many there are."""
    labels = labels_of(snap, "val_select")
    wrong = []
    for p in predictions(out, items, snap)["val_select"]:
        m = draw_result(p, labels[p["sha256"]], snap)
        if m["errors"] and label in (None, *m["fields"]):
            wrong.append(m)
    wrong.sort(key=lambda m: -m["errors"])
    return {
        "total": len(wrong),
        "examples": wrong[start : start + limit],
        "order": "errors",
    }


def image_summary(p, label, snap):
    """Scoring normalises text. Preserve changes to the text actually returned too."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    missed, extra = _differences(p, label, snap.class_ids, names)
    return len(missed) + len(extra), sorted(
        ((int(i), text), score) for i, text, score in p["values"]
    )


def draw_result(p, label, snap):
    """One image of a run as a person sees it: the values not read and those read but not there
    ("field text"), the fields they are of, and its errors (how many of both)."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    missed, extra = _differences(p, label, snap.class_ids, names)
    return {
        "sha": p["sha256"],
        "missed": " · ".join(f"{name} {t}" for name, t in missed),
        "extra": " · ".join(f"{name} {t}" for name, t in extra),
        "fields": sorted({name for name, _ in missed + extra}),
        "values": [
            {"field": names[snap.class_ids[int(i)]], "text": text, "score": score}
            for i, text, score in p["values"]
        ],
        "errors": len(missed) + len(extra),
        "size": _size(snap, p["sha256"]),
    }


def image_result(out, items, snap, sha):
    labels = labels_of(snap, "val_select")
    if sha not in labels:
        return None
    p = next(
        p for p in predictions(out, items, snap)["val_select"] if p["sha256"] == sha
    )
    return draw_result(p, labels[sha], snap)


def _size(snap, sha):
    with Image.open(Path(snap.dir) / "images" / f"{sha}.png") as image:
        return list(image.size)


def _said(label, names):
    """An image's values in words: each object's values, "field text", objects apart by " / "."""
    return " / ".join(
        " · ".join(f"{field} {text}" for field, text in one.items())
        for one in _objects(label, names)
    )


def samples(snap, label, per_class):
    """Training images holding each field (one field when named), field by field, with their
    values (truth_image); an image is shown once, under the first field it is chosen for."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    shown, images, taken = {}, [], set()
    for name in [c["name"] for c in snap.classes]:
        if label not in (None, name):
            continue
        for row in snap.rows("train"):
            held = {names[v["label_id"]] for v in row["label"]["objects"]}
            if (
                name not in held
                or row["sha256"] in taken
                or shown.get(name, 0) >= per_class
            ):
                continue
            shown[name] = shown.get(name, 0) + 1
            taken.add(row["sha256"])
            images.append(truth_image(snap, row))
    return images


def truth_image(snap, row):
    names = {c["label_id"]: c["name"] for c in snap.classes}
    return {
        "sha": row["sha256"],
        "caption": {"actual": _said(row["label"], names)},
        "size": _size(snap, row["sha256"]),
        "values": _objects(row["label"], names),
    }


def predict_checkpoints(
    var, root, record, ck, rows, threads, seconds, snap, stop=None, machine=None
):
    """The server's values read with a run's checkpoints, by the evaluation box (CHECKPOINTS):
    those of the training images detection.fit_rows chooses and of the evaluation images at
    rows."""
    return runner.predict_checkpoint_boxes(
        var,
        root,
        record,
        ck,
        rows,
        detection.fit_rows(detection._start(record)),
        threads,
        seconds,
        BOXEVAL,
        eval_args(root, len(snap.class_ids)),
        stop=stop,
        machine=machine,
    )


def checkpoint_fit(root, run_dir, snap, metric, scoring):
    """Each checkpoint's value_f1 on the training images the program learned from and on those it
    held out (the records' start; those detection.fit_rows chose), and the scoring's metric on
    val_select, by the evaluator, with how many images each is of (as detection.checkpoint_fit)."""
    classes = snap.class_ids
    labels = labels_of(snap, "val_select")
    run_dir = Path(run_dir)
    kept = json.loads((run_dir / "checkpoints/out/ckpt_values.json").read_text())
    train = snap.rows("train")  # in /data/train.pt's order
    log = [
        json.loads(line)
        for line in (run_dir / "work/record/log.jsonl").read_text().splitlines()
    ]
    start = next(r for r in log if r["type"] == "start")
    after = {r["file"]: r["after_steps"] for r in log if r["type"] == "checkpoint"}
    measured = set(detection.fit_rows(start))
    used = [i for i in start["used"] if i in measured]
    held = [i for i in start["holdout"] if i in measured]
    items = evalset.items(root)
    keep = [k for k, p in enumerate(kept["rows"]) if items[p][0] == "val_select"]
    shas = [items[kept["rows"][k]][1] for k in keep]

    def part(found, ids):
        preds = [{**found[i], "sha256": f"t{i}"} for i in ids]
        truth = {f"t{i}": train[i]["label"] for i in ids}
        try:
            hits = evaluate.value_hits(preds, truth, classes)
            task = evaluate.values_task(list(hits.values()), classes)[0]
        except evaluate.EvalError:
            return None
        return round(task[FIT_METRIC], 4)

    rows = []
    for name, by_train, by_val in zip(
        kept["files"], kept["train"], kept["val"], strict=True
    ):
        val = [{**by_val[k], "sha256": sha} for sha, k in zip(shas, keep, strict=True)]
        rows.append(
            {
                "checkpoint": name,
                "after_steps": after.get(name),
                "train_used": part(by_train, used),
                "train_holdout": part(by_train, held) if held else None,
                "val_select": {
                    metric: round(
                        score(val, {s: labels[s] for s in shas}, classes, scoring)[
                            "task"
                        ][metric],
                        4,
                    )
                },
            }
        )
    return {
        "images": {"used": len(used), "holdout": len(held), "val_select": len(shas)},
        "checkpoints": rows,
    }
