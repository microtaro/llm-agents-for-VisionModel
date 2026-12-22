"""What is particular to finding regions (instance segmentation, definition 20): finding boxes
(detection.py) with each object's region too. The scoring's values are the same, and a predicted
object is right when its region overlaps a true one's by the scoring's IoU (evaluate.MASK); the
metrics keep their names (map50, min_class_ap50: the regions' AP) and the figures are the boxes'
(sizes, shapes and places by the box round each region). The names are the task type's
(tasks.NAMES)."""

from functools import partial

import numpy

from . import detection, masks, models, shelf, snapshot
from .evaluate import MASK

FORM = snapshot.MASKS
KIND = "segmentation"
METRICS = detection.METRICS
WATCHED = detection.WATCHED
SCORING = detection.SCORING
FIGURES = detection.FIGURES
COUNTED = detection.COUNTED
CLASS_AXIS = detection.CLASS_AXIS
PER_CLASS = detection.PER_CLASS
FIT_METRIC = detection.FIT_METRIC
BOXEVAL = detection.BOXEVAL
SIZES = detection.SIZES
SIDE_BINS = detection.SIDE_BINS
ASPECT_BINS = detection.ASPECT_BINS
PLACE_BINS = detection.PLACE_BINS
ERROR_KINDS = detection.ERROR_KINDS
# COCO's maxDets: each region is kept as an RLE, so fewer than the boxes' 300.
MAX_MASKS = 100


def contract(db):
    """The task's contract, with the shelf as it is now (shelf.of_task)."""
    return f"""\
The problem is finding objects and their regions (instance segmentation): each image holds zero or
more objects, each a class, a box (x0, y0, x1, y1 in the image's pixels) and its region (the pixels
that are the object). You write complete training programs, one per trial. The server runs your
program in a sandbox, predicts held-out validation images with the model it trained, measures the
model, and scores it: the average precision of each class at IoU 0.5 between regions (an object
counts when its region overlaps a true object's region of its class by half or more), their mean
(map50) and the lowest (min_class_ap50). Everything inside the program is your choice: the
architecture, pretrained weights or not, the training recipe, augmentation, synthetic images, and so
on. The server measures the model on one image on the machine the run is on: its GPU when it has
one, else its CPU with the app's training threads (latency_ms: the median of up to 20 runs after
3 to warm up, stopping after 10 s of them), and the memory it takes (memory_mb: on a GPU the
growth of its allocated memory, on a CPU of the process's peak RSS), with the machine's spec.
A model over a limit does not count, however good its metric.

The sandbox
- {models.PACKAGES}.
  No other packages and no internet. OMP_NUM_THREADS is set to the app's training threads.
- /data/train.pt: torch.load gives {{"images": [uint8 [3, H, W] RGB], "boxes": [float [n, 4] x0, y0,
  x1, y1 in pixels], "labels": [int64 [n] class index], "masks": [bool [n, H, W] each object's
  region], "classes": [names]}}, one entry per image (n may be 0). There are no validation labels:
  to choose settings inside your program, split train.
- Pretrained weights are cached for these models (TORCH_HOME and HF_HOME are set; nothing is
  downloaded): the COCO model to fine-tune as a whole (give it box and mask predictors for these
  classes), the others as backbones (ImageNet classifiers, and encoders learnt without labels as DINOv3:
  a ViT gives one map, so build the levels a detector needs from it).
{models.prompted("segmenter")} Each line gives
  the parameters and the weights' published number:
{models.weights_text(shelf.of_task(db, KIND))}
{models.LIMITS}

Every trial's program trains a model: its LightningModule with the weights the record keeps
(below). The server predicts each image alone with its predict_step(batch, batch_idx): batch is a
list of one image, float [3, H, W] = pixels / 255 (RGB) at its own size; return a list with one
dict for it, as torchvision's Mask R-CNN gives: {{"boxes": float [n, 4] x0, y0, x1, y1 in the
image's pixels, "scores": float [n] in [0, 1], "labels": int64 [n] class index as /data/train.pt's
classes, "masks": float [n, 1, H, W] in [0, 1] at the image's size (over 0.5 is the region; bool is
taken as it is)}}, n as many objects as it found (torchvision's models count their labels from 1
with 0 the background: take 1 off). The server keeps the image's {MAX_MASKS} best. Your program's
own predictions are not used.

{models.TRAINING}
After the run, the server finds the objects in every training image and the validation images with
each checkpoint (the map50 on the images used and those held out says learning too little from too
much), then deletes the checkpoints. A program that does not import record is not run, and a model
whose records are missing or broken ({models.RECORDS}) does not count,
however good.

Past runs, read-only for any program: /runs/NN (NN = a trial's number, two digits) holds its
program.py and record/ (log.jsonl, one JSON object per line with its "type").
"""


def eval_args(root, n_classes):
    """What boxeval_det.py is told beyond the model, the images, the out dir and the threads: the
    classes, the most objects kept of an image, and that it keeps their regions."""
    return [str(n_classes), str(MAX_MASKS), "masks"]


def region_changes(before, after, snap, size):
    """Differences in area covered, independent of class or object correspondence."""

    def covered(p):
        region = numpy.zeros((size[1], size[0]), dtype=bool)
        for b, rle in zip(p["boxes"], p["masks"], strict=True):
            if detection._visible(b, snap):
                region |= masks.decode(rle)
        return region

    def difference(region):
        return {
            "pixels": int(region.sum()),
            "mask": masks.picture(masks.encode(region)),
        }

    left, right = covered(before), covered(after)
    return {"added": difference(right & ~left), "removed": difference(left & ~right)}


def predict_checkpoints(
    var, root, record, ck, rows, threads, seconds, snap, stop=None, machine=None
):
    """detection.predict_checkpoints told to keep the regions too."""
    return detection.predict_checkpoints(
        var,
        root,
        record,
        ck,
        rows,
        threads,
        seconds,
        snap,
        stop=stop,
        machine=machine,
        args=eval_args(root, len(snap.class_ids)),
    )


data_counts = detection.data_counts
labels_of = detection.labels_of
loss_facts = detection.loss_facts
box_shapes = detection.box_shapes
put_together = detection.put_together
write_box_data = partial(detection.write_box_data, shape=MASK)
predictions = partial(detection.predictions, shape=MASK)
score = partial(detection.score, shape=MASK)
watched = partial(detection.watched, shape=MASK)
guesses = partial(detection.guesses, shape=MASK)
paired = partial(detection.paired, shape=MASK)
samples = partial(detection.samples, shape=MASK)
truth_image = partial(detection.truth_image, shape=MASK)
by_size = partial(detection.by_size, shape=MASK)
pr_curves = partial(detection.pr_curves, shape=MASK)
threshold_counts = partial(detection.threshold_counts, shape=MASK)
error_kinds = partial(detection.error_kinds, shape=MASK)
overlaps = partial(detection.overlaps, shape=MASK)
one_image = partial(detection.one_image, shape=MASK)
image_result = partial(detection.image_result, shape=MASK)
draw_result = partial(detection.draw_result, shape=MASK)
image_summary = partial(detection.image_summary, shape=MASK)
mistaken = partial(detection.mistaken, shape=MASK)
checkpoint_fit = partial(detection.checkpoint_fit, shape=MASK)
final_score = partial(detection.final_score, shape=MASK)
