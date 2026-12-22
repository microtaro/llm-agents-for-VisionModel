"""Final scoring on test (design §9): the only reader of the test labels. Its result goes to the
records and the report, never back to the selector or the accept/stop decisions."""

from .sealed import read_test_labels


def score(var, snap, predictions, task):
    """test's score by the task's evaluator, from test's labels put to the scoring's classes (snap:
    the snapshot as the experiment's scoring sees it, scorings.Scored)."""
    labels = {
        sha: snap.label(label) for sha, label in read_test_labels(var, snap.id).items()
    }
    return task.final_score(labels, predictions, snap.class_ids, snap.scoring)
