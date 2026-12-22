import json
import logging
import sqlite3
import threading
import uuid
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from .config import VAR

VERSION = 9
SCHEMA = """
-- An experiment (definition 2, 3): one goal and everything tried for it. number: what people
-- call it by, "#3", given when it is made and never again; from_experiment_id: the one it is a
-- variation of (definition 2), none for a new one.
-- How runs are scored (definition 16, scorings.py): its values, its id made from them alone, and
-- the scoring classes' names (words, kept beside, never compared). Kept once per id.
CREATE TABLE scorings(key TEXT PRIMARY KEY, values_json TEXT NOT NULL, names_json TEXT NOT NULL,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE experiments(id TEXT PRIMARY KEY, number INTEGER NOT NULL UNIQUE, name TEXT NOT NULL,
  snapshot_id TEXT NOT NULL, scoring_key TEXT NOT NULL REFERENCES scorings(key),
  from_experiment_id TEXT REFERENCES experiments(id),
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, decision_id TEXT);
CREATE TABLE experiment_numbers(last INTEGER NOT NULL);
-- Every write of an experiment's plan (definition 3): the whole content each time, who wrote it,
-- for a worker the job, and the decision it came with (a person's or a decided box).
CREATE TABLE plan_writes(id INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment_id TEXT NOT NULL REFERENCES experiments(id), content_json TEXT NOT NULL,
  written_by TEXT NOT NULL, job_id TEXT, written_at TEXT NOT NULL, decision_id TEXT);
-- A trial (definition 3, 7): the trial it is compared with (none for the first), what it aims at,
-- its program, who made it and the decision it came with. number: "試行 3" in its experiment.
-- plan_id: the plan's write in force when it was decided (annotation's runs hold their plan's
-- version); thought: the number of the thought it checks, none when it checks none.
CREATE TABLE trials(id TEXT PRIMARY KEY, experiment_id TEXT NOT NULL REFERENCES experiments(id),
  number INTEGER NOT NULL, base_trial_id TEXT REFERENCES trials(id), aim TEXT NOT NULL,
  program TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, decision_id TEXT,
  plan_id INTEGER NOT NULL REFERENCES plan_writes(id), thought INTEGER,
  UNIQUE(experiment_id, number));
-- A thought (definition 3): the worker's hypothesis, how it is checked and what the check showed,
-- called by its number in the experiment ("考え 3"). Every write is its whole content, the last
-- the one now, the others its history (as the plan's writes); a worker's with the answer (job)
-- it was written in (definition 19).
CREATE TABLE thought_writes(id INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment_id TEXT NOT NULL REFERENCES experiments(id), number INTEGER NOT NULL,
  content_json TEXT NOT NULL, written_by TEXT NOT NULL, written_at TEXT NOT NULL, job_id TEXT);
-- The trials a thought's write read (definition 19 「読んだ」): those it came from, those that
-- checked it. Not the trials that check it, which name it themselves (trials.thought).
CREATE TABLE thought_reads(write_id INTEGER NOT NULL REFERENCES thought_writes(id),
  trial_id TEXT NOT NULL REFERENCES trials(id), PRIMARY KEY(write_id, trial_id));
-- One run of a trial (definition 3): its seed, its number in the trial, where its output is kept.
CREATE TABLE runs(id TEXT PRIMARY KEY, trial_id TEXT NOT NULL REFERENCES trials(id),
  experiment_id TEXT NOT NULL REFERENCES experiments(id), number INTEGER NOT NULL,
  seed INTEGER NOT NULL, out_dir TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(trial_id, number));
-- How a run ended: once (a run has no end until it ended).
CREATE TABLE run_ends(run_id TEXT PRIMARY KEY REFERENCES runs(id), status TEXT NOT NULL,
  started_at TEXT, ended_at TEXT NOT NULL, usage_json TEXT NOT NULL, error TEXT,
  problems_json TEXT NOT NULL);
-- A run's predictions scored on one split, by a scoring (its id) and the evaluator of digest
-- (definition 3, 16): compared only with those of the same both.
CREATE TABLE evaluations(id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL REFERENCES runs(id), split TEXT NOT NULL, scores_json TEXT NOT NULL,
  scoring TEXT NOT NULL REFERENCES scorings(key), digest TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(run_id, split));
-- The adoption (definition 4): the trial chosen, its run whose test predictions were scored, and
-- that one score on test, once per experiment.
CREATE TABLE adoptions(experiment_id TEXT PRIMARY KEY REFERENCES experiments(id),
  trial_id TEXT NOT NULL REFERENCES trials(id), run_id TEXT NOT NULL REFERENCES runs(id),
  scores_json TEXT NOT NULL, digest TEXT NOT NULL, decision_id TEXT NOT NULL,
  created_at TEXT NOT NULL);
-- Every tool call of a worker, only added to (improvements F15): who asked (the worker, its
-- experiment, chat and answer's job), the tool, its arguments as given, whether it went, and the
-- size and digest of what it was given back; the given itself is a file (agent_calls.py).
CREATE TABLE agent_calls(id INTEGER PRIMARY KEY AUTOINCREMENT, experiment_id TEXT, agent TEXT,
  chat_id INTEGER, job_id TEXT, tool TEXT NOT NULL, arguments_json TEXT NOT NULL,
  ok INTEGER NOT NULL, error_code TEXT, given_bytes INTEGER NOT NULL, given_sha256 TEXT NOT NULL,
  sheets INTEGER NOT NULL, took_ms REAL NOT NULL, called_at TEXT NOT NULL);
CREATE INDEX agent_calls_place ON agent_calls(experiment_id, id);
-- Every snapshot taken in by a command, only added to (improvements F16): which, from where, the
-- command as it was given, who and when. The snapshot itself is files (snapshot.py).
CREATE TABLE snapshot_imports(id INTEGER PRIMARY KEY AUTOINCREMENT, snapshot_id TEXT NOT NULL,
  source_json TEXT NOT NULL, command_json TEXT NOT NULL, imported_by TEXT NOT NULL,
  imported_at TEXT NOT NULL);
-- Every change of an app setting, only added to (improvements F14): which, from what to what, who
-- and when. The settings now are each one's last write (settings.read_settings).
CREATE TABLE settings_writes(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL,
  before_json TEXT NOT NULL, after_json TEXT NOT NULL, written_by TEXT NOT NULL,
  written_at TEXT NOT NULL);
CREATE INDEX settings_writes_key ON settings_writes(key, id);
-- A box: a decision a worker or the screen made ready, the tool and its arguments, waiting for a
-- person, kept with what came of it; its worker, what it showed and stood on, the values a
-- person changed, the line it came from; a worker's with its kind, its grounds (what it looked
-- at: proposal_grounds) and its expectation (definition 6), and for a trial with a base whether
-- the main metric on val_select should go up or down against it (expected) and the val_select
-- images it should change (proposal_images). No experiment: the library's.
CREATE TABLE proposals(id TEXT PRIMARY KEY, experiment_id TEXT REFERENCES experiments(id),
  bot TEXT NOT NULL, tool TEXT NOT NULL, args_json TEXT NOT NULL, title TEXT NOT NULL,
  reason TEXT NOT NULL, made_by TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL,
  decided_at TEXT, decided_by TEXT, outcome_json TEXT, agent TEXT, premise_json TEXT,
  preview_json TEXT, changed_json TEXT, from_event_id TEXT, seen_at TEXT, step TEXT,
  chat_id INTEGER, kind TEXT, expectation TEXT, expected TEXT CHECK(expected IN ('up', 'down')));
-- What a worker's proposal looked at (definition 6, 19 「見た」), in the order it named them: each a
-- show checked as the right shows it (its type, its one thing's id, its conditions, as counted).
CREATE TABLE proposal_grounds(proposal_id TEXT NOT NULL REFERENCES proposals(id),
  position INTEGER NOT NULL, type TEXT NOT NULL, object_id TEXT, where_json TEXT NOT NULL,
  count INTEGER NOT NULL, title TEXT NOT NULL, PRIMARY KEY(proposal_id, position));
-- The val_select images a trial's proposal says it should change, each once, with how (definition
-- 19 「変わるはず」, improvements I2); what was wrong with each is the base's result of it.
CREATE TABLE proposal_images(proposal_id TEXT NOT NULL REFERENCES proposals(id),
  position INTEGER NOT NULL, image TEXT NOT NULL, change TEXT NOT NULL,
  PRIMARY KEY(proposal_id, position), UNIQUE(proposal_id, image));
-- What a worker left for the others.
CREATE TABLE notes(id INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment_id TEXT NOT NULL REFERENCES experiments(id), agent TEXT, text TEXT NOT NULL,
  created_at TEXT NOT NULL);
-- The server's line of work: every answer and training run is one job, started when a slot and
-- memory allow, in order, across experiments (definition 9). No experiment: the library's;
-- bound_experiment_id: the experiment an answer is bound to. said_json: a worker's answer as it
-- gave it, each turn, with what of it the server could not use (never shown).
CREATE TABLE jobs(id TEXT PRIMARY KEY, experiment_id TEXT REFERENCES experiments(id),
  agent TEXT, kind TEXT NOT NULL, state TEXT NOT NULL, title TEXT NOT NULL,
  request_event_id INTEGER, run_id TEXT, wait_reason TEXT, error TEXT,
  created_at TEXT NOT NULL, started_at TEXT, ended_at TEXT,
  bound_experiment_id TEXT, said_json TEXT, subject TEXT);
-- The model shelf (definition 3, shelf.py): each model once, as it was added (its decision; the
-- first shelf by the system), and its states, the latest the one now (checking, usable, failed,
-- retired).
-- A model of the shelf measured on a machine before the first trial (estimates.py, definition 20):
-- its prediction's passes in seconds (of batch images each), or why it could not be measured.
CREATE TABLE measures(id INTEGER PRIMARY KEY AUTOINCREMENT, model TEXT NOT NULL,
  machine TEXT NOT NULL, device TEXT, px INTEGER NOT NULL, batch INTEGER NOT NULL,
  load_seconds REAL, passes_json TEXT, error TEXT, job_id TEXT, measured_at TEXT NOT NULL);
CREATE TABLE shelf_models(name TEXT PRIMARY KEY, entry_json TEXT NOT NULL,
  added_by TEXT NOT NULL, decision_id TEXT, added_at TEXT NOT NULL);
CREATE TABLE shelf_states(id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL REFERENCES shelf_models(name), state TEXT NOT NULL, why TEXT,
  by_actor TEXT NOT NULL, decision_id TEXT, at TEXT NOT NULL);
-- Each worker's talk and its chats, in its place: an experiment or the library (null). A chat
-- deleted is hidden, its lines kept.
CREATE TABLE agent_events(id INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment_id TEXT REFERENCES experiments(id), agent TEXT NOT NULL, kind TEXT NOT NULL,
  text TEXT NOT NULL, by_actor TEXT NOT NULL, created_at TEXT NOT NULL, model TEXT,
  elapsed_ms REAL, cost_json TEXT, tools_json TEXT, session_id TEXT, prompt_sha TEXT,
  job_id TEXT, data_json TEXT, closed_at TEXT, chat_id INTEGER);
CREATE TABLE agent_chats(id INTEGER PRIMARY KEY AUTOINCREMENT,
  experiment_id TEXT REFERENCES experiments(id), agent TEXT NOT NULL, created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL, deleted_at TEXT, deleted_by TEXT);
-- A decision (definition 4): what it fixed, who decided it, who asked for it, the box it came
-- from (one at most); only added to. No experiment: the library's.
CREATE TABLE decisions(id TEXT PRIMARY KEY, experiment_id TEXT REFERENCES experiments(id),
  kind TEXT NOT NULL CHECK(kind IN ('experiment','plan','trial','start','stop','trial_stop',
    'adopt','shelf_add','shelf_retire')),
  content_json TEXT NOT NULL, decided_by TEXT NOT NULL, requested_by TEXT NOT NULL,
  proposal_id TEXT UNIQUE REFERENCES proposals(id), outcome_json TEXT, decided_at TEXT NOT NULL);
CREATE INDEX plan_writes_experiment ON plan_writes(experiment_id, id);
CREATE INDEX runs_trial ON runs(trial_id, number);
CREATE INDEX thought_writes_experiment ON thought_writes(experiment_id, number, id);
"""

log = logging.getLogger("modelloop")


def now():
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def new_id(prefix=""):
    return prefix + str(uuid.uuid4())


def encoded(value):
    """Canonical JSON: sorted keys, no NaN."""
    return json.dumps(value, ensure_ascii=False, sort_keys=True, allow_nan=False)


def default_path():
    return VAR / "loop17.db"


class Database:
    """One connection used by one thread at a time (routes run on worker threads)."""

    def __init__(self, path=None):
        path = Path(path or default_path())
        if not path.is_absolute():
            raise ValueError("The database path must be absolute")
        path.parent.mkdir(parents=True, exist_ok=True)
        created = not path.exists()
        self.path = path
        self.created = created
        self.lock = threading.RLock()
        self.connection = sqlite3.connect(
            path, check_same_thread=False, isolation_level=None
        )
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA foreign_keys=ON")
        self.connection.execute("PRAGMA journal_mode=WAL")
        version = self.connection.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            self.connection.executescript(SCHEMA + f"PRAGMA user_version={VERSION};")
            self.connection.execute("INSERT INTO experiment_numbers(last) VALUES(0)")
            if created:
                log.info("Created a new database at %s", path)
        elif version != VERSION:
            raise RuntimeError(f"Database version {version} is not {VERSION}")

    def storage(self):
        """Where the records are kept and how big the database is, measured on disk."""
        size = sum(
            p.stat().st_size
            for p in (self.path, Path(f"{self.path}-wal"), Path(f"{self.path}-shm"))
            if p.exists()
        )
        return {"database": {"path": str(self.path), "bytes": size}}

    def execute(self, sql, parameters=()):
        with self.lock:
            return self.connection.execute(sql, parameters).fetchall()

    def columns(self, table):
        """The names of a table's columns."""
        return {r["name"] for r in self.execute(f"PRAGMA table_info({table})")}

    def one(self, sql, parameters=()):
        rows = self.execute(sql, parameters)
        return rows[0] if rows else None

    @contextmanager
    def transaction(self):
        """Everything inside commits together; nested use joins the outer one."""
        with self.lock:
            if self.connection.in_transaction:
                yield
                return
            self.connection.execute("BEGIN IMMEDIATE")
            try:
                yield
                self.connection.execute("COMMIT")
            except BaseException:
                self.connection.execute("ROLLBACK")
                raise

    def close(self):
        with self.lock:
            self.connection.close()
