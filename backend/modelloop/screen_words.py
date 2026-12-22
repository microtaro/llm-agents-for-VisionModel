"""The screen's words for the workers' rules, in one place (annotation's agent_app/screen_words.py:
the list copied into every prompt said different things). Each prompt puts words() where it says
how to speak; the words are those of the screen's dictionary (frontend/src/i18n). The dictionary
itself (dictionary()) names what a worker reads by the screen's words (the settings).
"""

import json
from functools import cache

from .config import REPO

# The screen's dictionary (frontend/src/i18n).
DICTIONARY = REPO / "frontend/src/i18n"

# (the screen's word, in English, what it is, the words never used for it)
WORDS = (
    (
        "実験",
        "experiment",
        "one goal and everything tried for it; #3 is its number",
        None,
    ),
    (
        "計画書",
        "plan",
        "the experiment's goal, measure, limits, budget and what is left to the worker",
        None,
    ),
    (
        "固定版",
        "snapshot",
        "the images, labels and splits an experiment learns from",
        None,
    ),
    ("試行", "trial", "one change tried, from the trial it builds on", None),
    ("実行", "run", "one run of a trial (its seed); a trial may have several", None),
    ("評価", "evaluation", "a run's predictions scored on one split", None),
    (
        "決定",
        "decision",
        (
            "what changes the records; one a worker made ready waits for the person"
            " as 決定待ち / waiting decision"
        ),
        "承認",
    ),
    (
        "見た所",
        "grounds",
        "what a proposal stands on: the things looked at",
        "根拠のない提案",
    ),
    (
        "backbone",
        "backbone",
        (
            "the part of a model that takes features from an image (a classifier's body, used"
            " under a detection or region head); a vision term, said as it is"
        ),
        "背骨",
    ),
    ("頼む", "ask", "only a person asking a worker", None),
    ("あなたの番", "your turn", "what waits for the person", None),
)
SAYING = (
    "A number of things you say there are to choose from is the number of your options; when"
    " they do not all fit, say the rest are on the right. A cost you compare or estimate names"
    " its model. What the server refused, say as it said it, never as a maybe. In English, a"
    ' name goes in quotes (#3 "Circles"), never 「」.'
)
# The language a worker answers in, the same for every worker.
LANGUAGE = (
    "in the language the person wrote in (when their words show none, as a number alone, their"
    " screen's: context.language)"
)
# Times as the screen says them.
TIMES = (
    "Times you read end in Z (UTC): say them in the person's time, as context.now (their time"
    " now, with its offset from UTC) shows, as 10/29 18:20, with no zone named."
)
WORKERS = (
    "The workers: 受付 / Guide (reception, the library's) and 担当 / Steward (steward, an"
    " experiment's); a worker is called by its name alone."
)


def words():
    """How to name things, as one sentence of a prompt."""
    said = []
    for word, english, means, never in WORDS:
        notes = "; ".join(n for n in (means, f"never {never}" if never else None) if n)
        said.append(f"{word} / {english}" + (f" ({notes})" if notes else ""))
    return f"Use the screen's words: {', '.join(said)}. {WORKERS} {TIMES} {SAYING}"


@cache
def dictionary():
    """The screen's words by key, in each of its languages."""
    return {
        lang: json.loads((DICTIONARY / f"{lang}.json").read_text(encoding="utf-8"))
        for lang in ("ja", "en")
    }


def screen(key):
    """A key's words on the screen, in each language."""
    return {lang: words.get(key) for lang, words in dictionary().items()}
