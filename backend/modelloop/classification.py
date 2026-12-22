"""What is particular to the image-class problem (definition 7, 8): the box's data, the program's
contract, turning predictions into scores and where the score is lost. The names are the task
type's (definition 20, tasks.NAMES)."""

from pathlib import Path

import torch

from . import analyses, evalset, evaluate, models, runner, shelf, snapshot

FORM = snapshot.IMAGE_CLASS
KIND = "classification"
METRICS = ("accuracy", "macro_recall", "min_class_recall")
WATCHED = ()  # nothing watched but the main metrics
SCORING = {}  # no values of its own beyond the classes and the metrics
# The server predicts with the program's checkpoints (the fit and the curves' val).
# The task's basic figures of the data and results tabs (figures.py makes them), what the classes
# figure counts, and the evaluation's value of each class with its axis (the by_class figure).
FIGURES = {
    "data": ("data_classes", "data_samples", "data_same_look", "data_suspects"),
    "results": (
        "trials_map",
        "trials_usage",
        "trials_curve",
        "trials_training",
        "trial_fit",
        "trial_confusion",
        "trial_by_class",
        "trials_by_class",
        "trial_mistakes",
    ),
}
COUNTED = "images"
CLASS_AXIS = "class"  # what its classes are called on a figure's axis
PER_CLASS = ("per_class_recall", "recall")
TOP_CONFUSIONS = 5
BOXEVAL = Path(__file__).with_name("boxeval.py")


def contract(db):
    """The task's contract, with the shelf as it is now (shelf.of_task)."""
    return f"""\
The problem is image classification. You write complete training programs, one per trial. The
server runs your program in a sandbox, takes the one model it exports, predicts held-out
validation images with that model, measures the model, and scores it. Everything inside the
program is your choice: the architecture, pretrained weights or not, the training recipe,
augmentation, synthetic training images, an internal search, an ensemble inside the one exported
model, and so on. The server measures the model on one image on the machine the run is on: its GPU when it has
one, else its CPU with the app's training threads (latency_ms: the median of up to 20 runs after
3 to warm up, stopping after 10 s of them), and the memory it takes (memory_mb: on a GPU the
growth of its allocated memory, on a CPU of the process's peak RSS), with the machine's spec.
A model over a limit does not count, however good its metric.

The sandbox
- {models.PACKAGES}.
  No other packages and no internet. OMP_NUM_THREADS is set to the app's training threads.
- /data/train.pt: torch.load gives {{"x": uint8 tensor [N, 3, H, W] RGB, "y": int64 [N] class
  index, "classes": [names]}}. There are no validation labels: to choose settings inside your
  program, split train yourself.
- Pretrained ImageNet weights are cached for these models (TORCH_HOME and HF_HOME are set; nothing
  is downloaded). No other weights exist. Each line gives the parameters with the 1000-class head
  and the weights' published ImageNet-1K top-1 at the image size:
{models.weights_text(shelf.of_task(db, KIND))}
{models.LIMITS}

Every trial's program trains a model: its LightningModule with the weights the record keeps
(below). The server predicts with its predict_step(batch, batch_idx): batch is float [B, 3, 32,
32] = pixels / 255 (RGB); return [B, num_classes] logits in class order. Put any normalisation or
resizing inside it. Your program's own predictions are not used.

{models.TRAINING}
After the run, the server predicts every training image and the validation images with each
checkpoint, then deletes the checkpoints. A program that does not import record is not run, and
a model whose records are missing or broken ({models.RECORDS}) does not
count, however good.

Past runs, read-only for any program: /runs/NN (NN = a trial's number, two digits) holds its
program.py, record/ (log.jsonl, one JSON object per line with its "type"; seen.pt, if kept) and
train_logits.pt ({{"files": checkpoint names, "logits": [checkpoints, N, classes]}}: the server's
predictions of /data/train.pt with each checkpoint).
"""


def write_box_data(root, snap, seed):
    """The box's data, once: train with labels, and the evaluation images of every split mixed
    in one order without labels. The order is kept outside the box."""
    root = Path(root)
    if evalset.written(root):
        return
    (root / "data" / "torch").mkdir(parents=True)  # the mount point of the weights
    (root / "eval").mkdir()
    index = {c["label_id"]: i for i, c in enumerate(snap.classes)}
    train = snap.rows("train")
    torch.save(
        {
            "x": snapshot.images(snap.dir, [r["sha256"] for r in train]),
            "y": torch.tensor([index[r["label"]["label_id"]] for r in train]),
            "classes": [c["name"] for c in snap.classes],
        },
        root / "data" / "train.pt",
    )
    items = evalset.order(snap, seed)
    torch.save(
        snapshot.images(snap.dir, [sha for _, sha in items]),
        root / "eval" / "images.pt",
    )
    evalset.keep(root, items)


def eval_args(root, n_classes):
    """What boxeval.py is told beyond the model, the images, the out dir and the threads."""
    return [str(n_classes)]


def data_counts(rows, names):
    """A split's images by class, as the worker and the person see the data."""
    counts = {}
    for r in rows:
        name = names[r["label"]["label_id"]]
        counts[name] = counts.get(name, 0) + 1
    return {"images_by_class": counts}


def labels_of(snap, split):
    return {r["sha256"]: r["label"]["label_id"] for r in snap.rows(split)}


def predictions(out, items, snap):
    """The run's predictions by split, from what the server measured in the box (the scored
    snapshot is not needed: the model gives the classes itself)."""
    probs = torch.load(Path(out) / "eval" / "out" / "probs.pt", weights_only=True)
    preds = {s: [] for s in evalset.SPLITS}
    for (split, sha), p in zip(items, probs.tolist(), strict=True):
        preds[split].append({"sha256": sha, "probs": p})
    return preds


def score(preds, labels, classes, scoring):
    return evaluate.evaluate(preds, labels, classes)


def watched(out, shas, snap):
    """An epoch's watch predictions (watch.py), the images in shas' order."""
    probs = torch.load(Path(out) / "probs.pt", weights_only=True)
    return [
        {"sha256": sha, "probs": p} for sha, p in zip(shas, probs.tolist(), strict=True)
    ]


def put_together(preds, to, k):
    """Predictions of the run's classes as another scoring's k classes (to: the run's class index
    to the other's): a class put together has the sum of its classes' probabilities."""
    out = []
    for p in preds:
        probs = [0.0] * k
        for i, value in enumerate(p["probs"]):
            probs[to[i]] += value
        out.append({"sha256": p["sha256"], "probs": probs})
    return out


def guesses(out, items, snap):
    """val_select's {sha256: guessed label_id} of a run, for comparing runs image by image."""
    return guesses_of(predictions(out, items, snap), snap.class_ids)


def guesses_of(preds, classes):
    """val_select's {sha256: guessed label_id} of predictions by split."""
    return {
        p["sha256"]: classes[max(range(len(classes)), key=p["probs"].__getitem__)]
        for p in preds["val_select"]
    }


def mistaken(out, items, snap, limit=24, start=0, label=None):
    """val_select's wrong images of a run, the most confident first, from the start-th on (of one
    true class when named): for a person only. total: how many there are (of that class)."""
    return mistaken_of(predictions(out, items, snap), snap, limit, start, label)


def mistaken_of(preds, snap, limit=24, start=0, label=None):
    """mistaken, of predictions by split."""
    labels = labels_of(snap, "val_select")
    wrong = [
        m
        for p in preds["val_select"]
        if (m := draw_result(p, labels[p["sha256"]], snap))["errors"]
    ]
    wrong.sort(key=lambda m: -m["confidence"])
    if label is not None:
        wrong = [m for m in wrong if m["actual"] == label]
    return {
        "total": len(wrong),
        "examples": wrong[start : start + limit],
        "order": "confidence",
    }


def image_summary(p, label, snap):
    """Errors and (output, confidence) pairs for the comparison. Use ids, not names."""
    best = max(range(len(snap.class_ids)), key=p["probs"].__getitem__)
    return int(snap.class_ids[best] != label), [(best, p["probs"][best])]


def draw_result(p, label, snap):
    """One image of a run as a person sees it: its true class, the class given and how sure, and
    its errors (1 when the class given is not the true one)."""
    classes = snap.class_ids
    names = {c["label_id"]: c["name"] for c in snap.classes}
    best = max(range(len(classes)), key=p["probs"].__getitem__)
    return {
        "sha": p["sha256"],
        "actual": names[label],
        "predicted": names[classes[best]],
        "confidence": p["probs"][best],
        "errors": int(classes[best] != label),
    }


def image_result(out, items, snap, sha):
    labels = labels_of(snap, "val_select")
    if sha not in labels:
        return None
    p = next(
        p for p in predictions(out, items, snap)["val_select"] if p["sha256"] == sha
    )
    return draw_result(p, labels[sha], snap)


def truth_image(snap, row):
    names = {c["label_id"]: c["name"] for c in snap.classes}
    return {
        "sha": row["sha256"],
        "caption": {"actual": names[row["label"]["label_id"]]},
    }


def samples(snap, label, per_class):
    """The first training images of each class (of one class when named), class by class, each
    with its class (truth_image)."""
    names = {c["label_id"]: c["name"] for c in snap.classes}
    shown, images = {}, []
    for row in snap.rows("train"):
        name = names[row["label"]["label_id"]]
        if label not in (None, name) or shown.get(name, 0) >= per_class:
            continue
        shown[name] = shown.get(name, 0) + 1
        images.append(truth_image(snap, row))
    order = {c["name"]: i for i, c in enumerate(snap.classes)}
    return sorted(images, key=lambda image: order[image["caption"]["actual"]])


FIT_METRIC = "accuracy"  # what a checkpoint is measured by on the training images


def suspected(run_dir, snap):
    """The training images whose label the run's last checkpoint doubts: those it gives another
    class, the most confident first (the server's predictions of the training images; the model
    says so, it is no proof). (the checkpoint's file, [{sha, actual, predicted, confidence}]);
    OSError when the run kept no checkpoint predictions."""
    kept = torch.load(
        Path(run_dir) / "checkpoints/out/train_logits.pt", weights_only=True
    )
    probs = kept["logits"][-1].softmax(1)
    names = {c["label_id"]: c["name"] for c in snap.classes}
    index = {c: i for i, c in enumerate(snap.class_ids)}
    doubted = []
    for i, row in enumerate(snap.rows("train")):
        best = int(probs[i].argmax())
        if best != index[row["label"]["label_id"]]:
            doubted.append(
                {
                    "sha": row["sha256"],
                    "actual": names[row["label"]["label_id"]],
                    "predicted": names[snap.class_ids[best]],
                    "confidence": round(float(probs[i][best]), 3),
                }
            )
    doubted.sort(key=lambda d: -d["confidence"])
    return kept["files"][-1], doubted


def predict_checkpoints(
    var, root, record, ck, rows, threads, seconds, snap, stop=None, machine=None
):
    """The server's predictions with a run's checkpoints (boxckpt.py): logits of every training
    image and of the evaluation images at rows."""
    return runner.predict_checkpoints(
        var,
        root,
        record,
        ck,
        rows,
        threads,
        seconds,
        len(snap.class_ids),
        stop=stop,
        machine=machine,
    )


def checkpoint_fit(root, run_dir, snap, metric, scoring):
    """Each checkpoint's accuracy on the used and held-out training images and the metric on
    val_select (analyses.checkpoints)."""
    train = torch.load(Path(root) / "data" / "train.pt", weights_only=True)
    context = analyses.Context(
        root=Path(root),
        items=evalset.items(root),
        labels=labels_of(snap, "val_select"),
        classes=snap.class_ids,
        names=[c["name"] for c in snap.classes],
        metric=metric,
        train_y=train["y"].tolist(),
    )
    return analyses.checkpoints({"number": None, "out_dir": run_dir}, context)


def final_score(labels, predictions, classes, scoring):
    """test's score from the labels final_eval.py reads: the evaluator takes class ids."""
    return score(
        predictions,
        {sha: label["label_id"] for sha, label in labels.items()},
        classes,
        scoring,
    )


def _weights(task, form, classes, metric):
    """What one more right image of a class adds to the metric, by class index."""
    n = [sum(row) for row in form["confusion"]]
    total = sum(n)
    k = len(classes)
    if metric == "accuracy":
        return [1 / total] * k
    if metric == "macro_recall":
        return [1 / (n[i] * k) if n[i] else 0.0 for i in range(k)]
    recall = form["per_class_recall"]
    lowest = min(range(k), key=lambda i: recall.get(classes[i], 1.0))
    return [1 / n[i] if i == lowest and n[i] else 0.0 for i in range(k)]


def where_lost(task, form, classes, names, metric):
    """Where the metric is lost: by class and by confusion, the largest first. `gain` is the most
    the metric can come back if all those images were right."""
    weights = _weights(task, form, classes, metric)
    matrix = form["confusion"]
    k = len(classes)
    lost = 1 - task[metric]
    by_class = []
    for i in range(k):
        n = sum(matrix[i])
        wrong = n - matrix[i][i]
        gain = wrong * weights[i]
        by_class.append(
            {
                "class": names[i],
                "recall": matrix[i][i] / n if n else None,
                "images": n,
                "wrong": wrong,
                "gain": gain,
                "share": gain / lost if lost > 0 else 0.0,
            }
        )
    by_class.sort(key=lambda c: -c["gain"])
    pairs = [
        {
            "true": names[i],
            "predicted": names[j],
            "images": matrix[i][j],
            "of": sum(matrix[i]),
            "gain": matrix[i][j] * weights[i],
        }
        for i in range(k)
        for j in range(k)
        if i != j and matrix[i][j]
    ]
    pairs.sort(key=lambda p: -p["gain"])
    return by_class, pairs[:TOP_CONFUSIONS]


def loss_facts(task, form, classes, names, metric, scoring):
    """Where the metric is lost, as facts: (key, item, text, images, values), the largest first."""
    by_class, pairs = where_lost(task, form, classes, names, metric)
    out = [
        (
            f"class.{c['class']}",
            f"{c['class']} の失点",
            (
                f"{c['class']} 再現率 {c['recall']:.4f}（{c['images']} 枚）。"
                f"全部直すと最大 +{c['gain']:.4f}（残りの {c['share']:.1%}）"
            ),
            c["images"],
            {k: c[k] for k in ("class", "recall", "wrong", "gain", "share")},
        )
        for c in by_class
    ]
    out += [
        (
            f"confuse.{p['true']}.{p['predicted']}",
            "取り違え",
            (
                f"{p['true']} を {p['predicted']} と予測 {p['images']}/{p['of']} 枚。"
                f"全部直すと最大 +{p['gain']:.4f}"
            ),
            p["of"],
            {"images_wrong": p["images"], "gain": p["gain"]},
        )
        for p in pairs
    ]
    return out


def paired(a, b, labels, classes, metric, scoring, reps=1000):
    g = torch.Generator().manual_seed(0)
    by_class = {}
    for sha, label in labels.items():
        by_class.setdefault(label, []).append(sha)
    sizes = torch.tensor([len(s) for s in by_class.values()], dtype=torch.float64)

    def value(recalls):  # [classes, ...] -> [...]
        if metric == "macro_recall":
            return recalls.mean(0)
        if metric == "min_class_recall":
            return recalls.min(0).values
        shape = (-1, *([1] * (recalls.dim() - 1)))
        return (recalls * sizes.reshape(shape)).sum(0) / sizes.sum()

    picks = [
        torch.randint(len(s), (reps, len(s)), generator=g) for s in by_class.values()
    ]

    def side(runs):
        """The whole value of each run, and each resample's mean over its resampled runs."""
        right = [
            torch.tensor(
                [[float(run[sha] == label) for sha in shas] for run in runs],
                dtype=torch.float64,
            )
            for label, shas in by_class.items()
        ]  # each class: [runs, images]
        whole = value(torch.stack([r.mean(1) for r in right]))  # [runs]
        boot = value(
            torch.stack([r[:, p].mean(2) for r, p in zip(right, picks, strict=True)])
        )
        chosen = torch.randint(
            len(runs), (reps, len(runs)), generator=g
        )  # [reps, runs]
        return whole.mean(), boot.gather(0, chosen.T).mean(0)  # boot: [runs, reps]

    whole_a, boot_a = side(a)
    whole_b, boot_b = side(b)
    lo, hi = torch.quantile(
        boot_a - boot_b, torch.tensor([0.025, 0.975], dtype=torch.float64)
    ).tolist()
    return {
        "diff": round((whole_a - whole_b).item(), 4),
        "interval95": [round(lo, 4), round(hi, 4)],
        "beyond_error": lo > 0 or hi < 0,
        "runs": [len(a), len(b)],
    }
