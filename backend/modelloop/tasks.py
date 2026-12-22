"""The task type (definition 20): which task module a snapshot's labels go to, and the maps made from
the modules' own names. The training, the facts and the figures call a task's names and do not ask
the form; only this file and snapshot.py tell the forms apart."""

from . import classification, detection, features, ocr, segmentation

# What every task module has (definition 20).
NAMES = (
    "FORM",
    "KIND",
    "METRICS",
    "WATCHED",
    "SCORING",
    "contract",
    "FIT_METRIC",
    "FIGURES",
    "COUNTED",
    "CLASS_AXIS",
    "PER_CLASS",
    "BOXEVAL",
    "data_counts",
    "write_box_data",
    "eval_args",
    "labels_of",
    "predictions",
    "score",
    "final_score",
    "guesses",
    "paired",
    "loss_facts",
    "mistaken",
    "samples",
    "predict_checkpoints",
    "checkpoint_fit",
)
# Each form's own task; a task that reads another's form (features: classes, definition 17) is
# chosen by the scoring alone.
BY_FORM = {m.FORM: m for m in (classification, detection, segmentation, ocr)}
BY_KIND = {m.KIND: m for m in (*BY_FORM.values(), features)}
READS = {
    classification.FORM: (classification, features),
    detection.FORM: (detection,),
    segmentation.FORM: (segmentation, detection),
    ocr.FORM: (ocr,),
}


def of(snap):
    """The task a snapshot is scored as: a scoring's view says its own (scorings.Scored), a
    snapshot alone is its form's."""
    return BY_KIND[snap.task] if snap.task else BY_FORM[snap.form]


def can_read(form):
    """The tasks (their kinds) a snapshot of this form can be scored as, its own first."""
    return [m.KIND for m in READS[form]]


def reads_regions(form):
    """Whether the task of this form learns and is scored by each object's region."""
    return BY_FORM[form] is segmentation
