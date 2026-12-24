import type { ShelfState } from "@/lib/shelf";
// What the app server returns (backend/modelloop), in annotation's shapes (agent_app/ui's
// api/types.ts) with the place an experiment. Only the fields the screens use.

/** What waits for the person in one place: the library (no experiment) or an experiment, every
 * worker's together. */
export interface TurnPlace {
  number?: number | null;
  pending?: PendingReply[];
  experiment_id: string | null;
  name: string | null;
  boxes: number;
  questions: number;
  trouble: number;
  count: number;
}

/** The person's turns everywhere: the places with any, the library first, and their sum. */
export interface Turns {
  count: number;
  places: TurnPlace[];
}

/** An option of a worker's question: its words, whether the worker recommends it, and the plan's
 * items it writes as the person's decision when chosen (none: words only). */
export interface QuestionOption {
  label: string;
  recommend: boolean;
  plan?: Partial<PlanContent> | null;
}

export interface Cost {
  usd: string | null;
  known_usd: string | null;
}

/** The plan's items (definition 3); an item not given is not in it (open), null decided as
 * none. */
export interface PlanContent {
  goal?: string;
  samples?: { image: string; note: string }[] | null;
  leave_out?: string[] | null;
  /** The main metric's value aimed at on val_select. */
  target?: number | null;
  /** The models used (of the shelf): one fixed, two to six compared first. */
  policy?: { candidates: string[]; why?: string | null } | null;
  /** The limits the server measures (plans.Limits). */
  limits?: { latency_ms?: number; memory_mb?: number } | null;
  /** What the server counts and keeps to (plans.Budget). */
  budget?: Budget | null;
  /** What is left to the worker (definition 5): the way, and when delegated, what it may
   * change in the trials it runs itself (plans.Scope). */
  scope?: {
    way: "consult" | "delegated";
    changeable?: string[];
    reporting?: "auto" | "trial" | "stop";
  };
  /** Where the runs go: "local" (this PC) or a machine's name, over SSH (definition 3). */
  machine?: string | null;
}

/** One write of an experiment's plan: the whole content each time. */
export interface Plan {
  id: number;
  content: PlanContent;
  written_by: string;
  written_at: string;
  decision_id: string | null;
}

/** An experiment (definition 2): one goal and everything tried for it. */
export interface LibraryTrial {
  number: number;
  model: string | null;
  mean: number | null;
  runs: number;
  scored: number;
  other_scoring: number;
}

export type LibraryActivity = Record<string, LibraryTrial[]>;

export interface TrainingSample {
  size?: [number, number];
  values?: Record<string, string>[];
  sha: string;
  src: string;
  label: string;
}

export interface Experiment {
  id: string;
  /** What people call it by, "#3": given when it is made, never again. */
  number: number;
  name: string;
  snapshot_id: string;
  /** The experiment it is a variation of (definition 2), or none. */
  from_experiment_id: string | null;
  created_by: string;
  created_at: string;
  plan: PlanContent;
  /** How its runs are scored (definition 16): chosen when it was made, kept until it ends. */
  scoring: Scoring;
}

/** A scoring's values (scorings.values_of): the task it learns and scores, the snapshot's classes
 * (label ids) put together, for boxes the overlap and the count score, for features the probe,
 * the main metric and those watched. */
export interface ScoringValues {
  task: string;
  groups: string[][];
  metric: string;
  watch: string[];
  iou?: number;
  count_score?: number;
  probe?: "knn" | "linear";
}

/** A scoring's task's axes (scorings.axes_of): what its classes are called (class: "class", or a
 * reading's "field") and what a checkpoint is measured by (fit), as figure.axis.* names them. */
export interface TaskAxes {
  class: string;
  fit: string;
}

/** How runs are scored: its id made from its values alone, the scoring classes' names and its
 * task's axes. Read from the library, with the experiments it was made for (by their numbers). */
export interface Scoring {
  key: string;
  values: ScoringValues;
  names: string[];
  axes: TaskAxes;
  experiments?: { id: string; number: number; name: string }[];
}

/** A scoring of the library (type scoring). Read in an experiment: its own (own: true) and those
 * its runs can be scored again by. */
export interface ScoringCard extends Scoring {
  own?: boolean;
  created_by: string;
  created_at: string;
}

/** A run's val scores by another scoring (type scored_as), beside its own main metric. */
export interface ScoredAsRun {
  run: number;
  seed: number;
  own: number | null;
  val_select: Record<string, number>;
  val_watch: Record<string, number>;
}

/** The runs' val scores by another scoring of the library (definition 16): for looking only. */
export interface ScoredAs {
  scoring: Scoring;
  own: string;
  metric: string;
  own_metric: string;
  trials: { trial: number; runs: ScoredAsRun[]; mean: number; spread: number | null }[];
  missing?: "own_scoring" | "other_task" | "not_put_together" | "no_scored_run";
}

/** An experiment on the snapshot, its best trial re-marked by the scoring an experiment would be
 * made with (the preview of experiment_create): val_select means, its own and by that scoring. */
export interface Remarked {
  experiment: { id: string; number: number; name: string };
  trial: number;
  own_metric: string;
  own: number;
  metric: string;
  mean?: number;
  missing?: "own_scoring" | "other_task" | "not_put_together";
}

/** A snapshot there is: the images, labels and splits an experiment learns from. */
export interface SnapshotCard {
  image_set?: string | null;
  partition?: string;
  training_annotation_key?: string;
  training?: {
    unit: "images" | "objects" | "values";
    by_label: Record<string, number>;
    empty_images: number | null;
  };
  id: string;
  form?: string;
  /** The tasks its labels can be scored as, its own first (the server's tasks.READS). */
  tasks?: string[];
  counts?: Record<string, number>;
  classes?: string[];
  /** The classes' label ids, in the order of classes. */
  class_ids?: string[];
  source?: Record<string, unknown>;
  /** It cannot be read (said, not left out). */
  error?: string;
}

export interface Note {
  id: number;
  agent: string | null;
  text: string;
  created_at: string;
}

/** A decision (definition 4): what it fixed, who decided it and who asked for it, the proposal it
 * came from (none: a person's own press). */
export interface Decision {
  id: string;
  experiment_id: string | null;
  kind: "experiment" | "plan" | "trial" | "trial_stop" | "start" | "stop" | "adopt";
  content: Record<string, unknown>;
  decided_by: string;
  requested_by: string;
  proposal_id: string | null;
  outcome: Record<string, unknown> | null;
  decided_at: string;
  /** A person's own decision just made: its title. */
  title?: string;
}

/** The decisions (the server's actions.DECISIONS). */
export type DecisionTool =
  | "experiment_create"
  | "plan_set"
  | "trial_run"
  | "experiment_start"
  | "experiment_stop"
  | "trial_stop"
  | "trial_adopt";


export interface MeasuredOn {
  device: "cuda" | "cpu";
  gpu: string | null;
  threads: number | null;
}


export interface AgentCall {
  id: number;
  agent: string | null;
  tool: string;
  arguments: Record<string, unknown>;
  ok: boolean;
  error: string | null;
  given_bytes: number;
  given?: {
    data?: {
      type?: string;
      items?: Record<string, unknown>[];
      figure?: Record<string, unknown>;
      sheet?: { number: number; role?: string; sha: string; trial?: number }[];
    };
  };
  missing?: string;
  sheets: number;
  took_ms: number;
  at: string;
}


export interface SettingsChange {
  key: string;
  before: unknown;
  after: unknown;
  by: string;
  at: string;
}

/** The adoption: the trial chosen, its run, and its one score on test (definition 4). */
export interface Adoption {
  trial: number;
  run: number;
  seed: number;
  test: Scores;
  created_at: string;
}

/** Why a trial cannot run now (the server's stops.status; definition 11). */
export interface StopReason {
  code: "adopted" | "not_started" | "stopped" | "budget" | "failures" | "target" | "plateau";
  [value: string]: unknown;
}


export interface Budget {
  runs?: number | null;
  hours?: number | null;
}

/** The budget and what is used of it: runs counted, hours the ended runs took, how long a run
 * takes here (none before one ended) and the runs not ended. */
/** One model the plan names in the estimate (estimates.of): measured on the plan's machine, or why
 * not yet (asked for and waiting or going, failed, a reader whose prediction a forward does not
 * time, or never asked). Seconds throughout. */
export interface EstimateModel {
  model: string;
  state: "measured" | "queued" | "running" | "failed" | "cannot" | "none";
  wait_reason?: string | null;
  error?: string;
  at?: string;
  device?: string;
  px?: number;
  batch?: number;
  repeats?: number;
  image_seconds?: number;
  load_seconds?: number;
  parts?: Record<"training" | "watch" | "evaluation" | "checkpoints" | "loading", number>;
  run_seconds?: number;
  budget_hours?: number | null;
}

/** Before the first trial, how long a run may take (type estimate; definition 20, C9). */
export interface Estimate {
  machine: string;
  counts: { train: number; val_select: number; val_watch: number; test: number };
  epochs: number;
  training_factor: number;
  budget: { runs?: number; hours?: number } | null;
  models: EstimateModel[];
}

export interface BudgetUsed {
  runs: number | null;
  used: number;
  hours: number | null;
  used_hours: number;
  hours_per_run: number | null;
  going: number;
}

/** Whether the experiment goes: when it started, its budget used and why it stopped. */
export interface ExperimentStatus {
  started_at: string | null;
  budget: BudgetUsed;
  reasons: StopReason[];
}

/** One step of a run's records (facts._curve). */
export interface RunStep {
  step: number;
  seen: number;
  /** The pass over the images the program learns from it is at (seen / used); null: not said. */
  epoch: number | null;
  loss: number;

  lr: Record<string, number>;
}

/** A run going or waiting (progress._run): how far one going is, from its records so far. */
export interface RunNow {
  run_id: string;
  trial: number;
  run: number;
  seed: number;
  state: "running" | "queued";
  since: string | null;
  limit_seconds: number;
  steps?: RunStep[];
  last?: RunStep | null;
  /** The epochs it plans in all (its Trainer's max_epochs); null: the program set none. */
  epochs?: number | null;
  missing?: string;
  /** The server's val_watch at each epoch's end so far (watch.py). */
  watch?: WatchPoint[];
  /** What changed in how it trains, where (B7), as values (F7). */
  changes?: RunChange[];

  preparing?: { model: string; index: number; count: number; since: string } | null;
}

/** What a change in how a run trains is (the box's record: boxrecord.KINDS). */
export type ChangeKind =
  | "freeze"
  | "unfreeze"
  | "param_groups"
  | "optimizer"
  | "schedule"
  | "training_images"
  | "sampling"
  | "augmentation"
  | "other";

/** A change in how a run trains as values (definition 3, F7): its kind, what it is in, before
 * and after, what did it (a callback, the datamodule, or "program" when the program said it) and,
 * when said, why. */
export interface ChangeValues {
  kind: ChangeKind;
  target: unknown;
  before: unknown;
  after: unknown;
  via: string | null;
  why: string | null;
}

/** A change in how a run trains, after a batch (the box's record found it or the program said
 * it). */
export interface RunChange extends ChangeValues {
  after_steps: number | null;
  step: number | null;
  /** null: the program did not say what it learns from, so no epoch. */
  epoch: number | null;
}

/** One epoch's end measured by the server on val_watch: its task metrics, or why it could not. */
export interface WatchPoint {
  epoch: number;
  after_steps: number;
  val_watch?: Record<string, number>;
  error?: string;
}

/** A trial going (progress.now: a run of it waits or goes): what it aims at, the trial it is
 * compared with, and how many of its runs ended of all. */
export interface TrialNow {
  number: number;
  aim: string;
  base: number | null;
  runs: number;
  ended: number;
}

/** Whose turn it is (progress.turns): the server's, an answer going, the person's, the
 * steward's (nothing moves until it does), or the experiment ended. */
export type Turn = "server" | "answering" | "person" | "steward" | "ended";

/** The experiment's start and the source of each individual item are independent.
 * The server derives both, and what to ask next, in plans.state. */
export interface PlanState {
  plan_id: number;
  started: boolean;
  items: {
    item: keyof PlanContent;
    status: "open" | "agent" | "person" | "outside" | "default" | "inherited";
    value?: unknown;
  }[];
  next: keyof PlanContent | null;
}

/** An experiment now (definition 3: the server's one place, progress.now). */
export interface ExperimentNow {
  turns: Turn[];
  trials: TrialNow[];
  runs: RunNow[];
  answers: { agent: AgentKey | null; state: "running" | "queued"; since: string }[];
  person: { boxes: number; questions: number };

  steward_failures?: { count: number; gave_up: boolean };
  status: ExperimentStatus;
  /** When whose turn it is last changed (a decision, a box decided or declined, a run ended). */
  last_event: string | null;
  /** Whether the steward was woken since then (definition 9). */
  woken: boolean;
  /** Each item of the plan and the next to ask. */
  plan: PlanState;
  /** What a run's watch points are said by: the main metric, and the plan's target. */
  watching: { metric: string; target: number | null };
}

export interface Proposal {
  id: string;
  /** None: a decision of the library (making an experiment). */
  experiment_id: string | null;

  bot: "library" | "plan" | "trial" | "experiment";
  /** The worker it is of (every box has one). */
  agent: AgentKey;
  tool: DecisionTool;
  args: Record<string, unknown>;
  title: string;
  reason: string;
  made_by: string;
  /** failed: the API refused it. withdrawn: what it stood on moved. applying: taken by one press
   * to be decided, for the moment it runs. */
  state: "open" | "applying" | "applied" | "declined" | "failed" | "withdrawn";
  /** What the state says, as the server counts it. */
  waiting: boolean;
  /** May be reviewed or declined here, but needs an execution environment to apply. */
  execution_blocked?: boolean;
  trouble: boolean;
  decided: boolean;
  created_at: string;
  decided_at: string | null;
  decided_by: string | null;
  outcome: Record<string, unknown> | null;
  /** What it shows: what applying does, by name, with the state now. */
  preview?: (Record<string, unknown> & { scope?: TrialScope }) | null;
  /** Values a person changed when applying: key -> [proposed, applied]. */
  changed?: Record<string, [unknown, unknown]> | null;
  from_event_id?: number | null;
  /** The chat of the worker's talk it was made in (its line is there). */
  chat_id?: number | null;
  seen_at?: string | null;
  /** A worker's: what it stands on, what it looked at (each as a show, counted) and what it
   * expects (definition 6). */
  kind?: "observation" | "knowledge" | "exploration" | null;
  grounds?: Shown[];
  expectation?: string | null;
  /** A trial with a base: the way the main metric should go against it. */
  expected?: "up" | "down" | null;

  expected_images?: { image: string; change: string }[] | null;
}

/** The workers: the library's reception and an experiment's steward. */
export type AgentKey = "reception" | "steward";
/** A worker's place: the library, or an experiment. */
export type WorkerPlace = "library" | "experiment";

/** A reference into a chat, without the answer or the proposal payload. */
export type PendingReply = { chat_id: number; title: string; created_at: string } & (
  | { kind: "proposal" | "trouble"; id: string }
  | { kind: "question" | "failed"; id: number }
);

export interface AgentInfo {
  pending: PendingReply[];
  agent: AgentKey;
  icon: string;
  place: WorkerPlace;
  /** Computed by the server: trouble (failed or outdated, not seen), you (boxes or a question
   * wait), working (jobs going or waiting), idle. */
  state: "idle" | "working" | "you" | "trouble";
  running: number;
  queued: number;
  /** Answers going or waiting. */
  answering?: number;
  /** Its answers going or waiting bound to this place's experiment. */
  bound?: number;
  /** The person's things: boxes to decide and questions to answer (waiting: both). */
  boxes: number;
  questions: number;
  waiting: number;
  trouble: number;
  /** The id of its newest line that is not the person's (the "new" mark). */
  last_event?: number | null;
  /** The chat of that line (unread lines in another chat open it). */
  last_event_chat?: number | null;
}

export interface AgentEvent {
  id: number;
  agent: AgentKey;
  /** open: a place the library's worker opens on the right. */
  kind: "human" | "ai" | "question" | "handoff_offer" | "open" | "note" | "failed";
  text: string;
  by: string;
  created_at: string;
  model: string | null;
  elapsed_ms: number | null;
  cost: Cost | null;
  /** Its tool calls: when each started (ms after the answer began) and took (ms). */
  tools: { tool: string; ok: boolean; at?: number | null; ms?: number | null }[];
  job_id: string | null;
  data: Record<string, unknown> | null;
  closed_at: string | null;
  /** The chat of the worker it is in. */
  chat_id?: number | null;
}

/** One of a worker's chats, in its history (the latest first). */
export interface AgentChat {
  pending_question?: string | null;
  id: number;
  created_at: string;
  updated_at: string;
  lines: number;
  /** The person's first words in it (null: nothing written yet). */
  title: string | null;
}

/** One job of the server's line of work. */
export interface Job {
  chat_id?: number;
  limit_seconds?: number;
  id: string;
  /** Its place: an experiment, or the library (null). */
  experiment_id: string | null;
  agent: AgentKey | null;
  kind: "run" | "answer_heavy";
  state: "queued" | "running" | "done" | "failed" | "cancelled";
  /** Waiting or going (queued, running), as the server counts it. */
  active: boolean;
  title: string;
  run_id: string | null;
  request_event_id: number | null;
  wait_reason: "slots" | "memory" | "same_agent" | "machine" | "execution" | null;
  /** Held for memory: how much is free and how much it waits for, in MB (null: not known). */
  memory?: { free_mb: number | null; need_mb: number };
  error: string | null;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
  position: number | null;
  /** An answer ended: the kind of the line it wrote. */
  said?: AgentEvent["kind"] | null;
  /** An answer going: its worker's tool calls going now and the tools of those done. */
  doing?: {
    updated_at?: string;
    /** written: a call still being written (B4), how many characters and lines so far. */
    going: {
      tool: string;
      args: Record<string, unknown>;
      written?: { chars: number; lines: number };
    }[];
    done: string[];
  } | null;
}

export interface JobList {
  jobs: Job[];
  running: number;
  queued: number;
}

/** The types of the things on the right (the server's object_types.TYPES). */
export type ObjectType =
  | "report"
  | "gallery"
  | "experiment"
  | "snapshot"
  | "plan"
  | "decision"
  | "proposal"
  | "note"
  | "paper"
  | "thought"
  | "trial"
  | "run"
  | "run_evaluation"
  | "shelf_model"
  | "experiment_status"
  | "experiment_now"
  | "figure"
  | "experiment_adoption"
  | "scoring_state"
  | "data_facts"
  | "estimate"
  | "trial_facts"
  | "trial_card"
  | "trial_changes"
  | "trial_path"
  | "trial_compare"
  | "settings"
  | "settings_history"
  | "agent_call"
  | "scoring"
  | "scoring_other";

/** How a run ended (the server's trials.ENDS); null: it waits or goes. */
export type RunStatus =
  | "scored"
  | "failed"
  | "timeout"
  | "no_model"
  | "no_records"
  | "records_broken"
  | "eval_failed"
  | "stopped"
  | "interrupted";

/** A run's predictions scored on one split: the task's metrics and the form's own parts. */
export interface Scores {
  task: Record<string, number>;
  form: Record<string, unknown>;
}

/** One run of a trial (definition 3). */
export interface Run {
  id: string;
  number: number;
  seed: number;
  status: RunStatus | null;
  started_at: string | null;
  ended_at: string | null;
  usage: Record<string, unknown> | null;
  error: string | null;
  problems: string[];
  evaluations: Partial<Record<"val_select" | "val_watch", Scores>>;
}

/** A trial (definition 3, 7): one change tried, compared with its base. */
export interface Trial {
  prepare_models?: string[] | null;
  id: string;
  number: number;
  base: number | null;
  aim: string;
  program: string;
  /** The plan's write in force when it was decided, and the thought it checks (none: none). */
  plan_id: number;
  thought: number | null;
  created_by: string;
  created_at: string;
  runs: Run[];
}

/** A trial as one card (facts.cards_of): its base, what it changed, what came of it. */
export interface TrialCard {
  trial: number;
  base: number | null;
  aim: string;
  thought: number | null;
  /** The kind of the proposal it was decided from; none: a person's own. */
  kind: string | null;
  runs: number;
  scored: number;
  mean: number | null;
  spread: number | null;
  base_mean: number | null;
  diff: number | null;
  interval95: [number, number] | null;
  base_scored: number | null;
  outcome: import("@/lib/map").Outcome;
  /** The worker's expected way of the main metric against the base (definition 6), and how it
   * came out; none: nothing was expected (the first trial, or a person's own). */
  expected: "up" | "down" | null;
  verdict: "hit" | "miss" | "unchanged" | "pending" | "unjudged" | null;
  /** How many val_select images its proposal expected it to change (figure trial_expected). */
  expected_images: number;
  best: boolean;
  added: number | null;
  removed: number | null;
  model_changes: { changed: string[]; outside: string[] } | null;
  usage: {
    wall_seconds: number | null;
    latency_ms: number | null;
    memory_mb: number | null;
    measured_on?: MeasuredOn | null;
  } | null;
  limits: Record<string, { limit: number; value: number | null; margin: number | null }>;
  /** The plan's items that say otherwise now than when it was decided. */
  plan_changed: string[];
}

/** A proposal's evidence and links, without its program or preview (definition 21). */
export type PathProposal = Pick<
  Proposal,
  | "id"
  | "experiment_id"
  | "agent"
  | "chat_id"
  | "tool"
  | "state"
  | "waiting"
  | "title"
  | "reason"
  | "kind"
  | "grounds"
  | "expectation"
  | "expected"
  | "created_at"
  | "decided_at"
  | "decided_by"
> & {
  base: number | null;
  thought: number | null;
  target: number | null;
  write?: number | null;
  changed_fields: string[];
  decline_reason: string | null;
};

type PathDecision = Pick<Decision, "id" | "kind" | "decided_by" | "requested_by" | "decided_at">;

export type EditValue =
  | number
  | string
  | boolean
  | null
  | { kind: string; inputs?: number; outputs?: number; layers?: number };
export interface EditHighlight {
  kind: "layer" | "model" | "group" | "keyword" | "constant";
  target: string;
  field: string;
  before: EditValue;
  after: EditValue;
}

export type TrialEffect = Pick<
  TrialCard,
  "trial" | "base" | "mean" | "base_mean" | "diff" | "outcome" | "scored" | "interval95"
> & {
  running: boolean;
  counts: { trial: number; run: number; missed: number; extra: number; found: number }[];
  count_score: number | null;
};

export interface TrialUse {
  effect?: TrialEffect | null;
  highlights?: EditHighlight[];
  trial: number | null;
  base: number | null;
  target: number | null;
  sources: number[];
  proposal: PathProposal | null;
  decision: PathDecision | null;
}

interface PredictedClasses {
  classes: number;
  total: number;
  only?: string;
  class_id?: string;
}

export interface PairedEffects {
  trial: number;
  base: number;
  seed: number | null;
  seeds: number[];
  with_curve: boolean;
  predictions?: ([PredictedClasses, PredictedClasses] | null)[];
  kind?: "correct" | "errors";
  classes?: number;
  count_score?: number | null;
  rows: {
    name?: string;
    class_id?: string;
    measure?: "missed" | "extra";
    values: ([number, number] | null)[];
  }[];
}
export interface TrialPath {
  paired_effects?: PairedEffects | null;
  checks?: ConditionResult[];
  trial: number;
  task: string;
  figures: string[];
  metric: string;
  card: TrialCard;
  model: string | null;
  measured: {
    run: number;
    seed: number;
    steps: number | null;
    untrained: boolean | null;
    predictions?: PredictedClasses | null;
    same_output_summary?: boolean;
    initial_groups?: { name: string; params: number }[] | null;
    counts: { found: number; missed: number; extra: number } | null;
    count_score: number | null;
  } | null;
  plan_id: number;
  decision: PathDecision | null;
  proposal: PathProposal | null;
  before: Thought | null;
  latest: Thought | null;
  next_check?: number | null;
  sources: { trial: number; grounds: number[]; read_by_thought: boolean }[];
  read_by: Thought[];
  uses: TrialUse[];
  options?: { proposals: string[]; ideas: number[] };
}

export type CurveSeries = "val_select" | "train_used" | "train_holdout" | "loss" | "val_watch";

export interface SeedScore {
  seed: number;
  base_run: number | null;
  before: number | null;
  run: number | null;
  score: number | null;
  difference: number | null;
  met?: boolean;
  repeat_run?: number;
  repeat_score?: number;
  variation?: number;
  threshold?: number;
}

export interface Condition {
  measure: "score" | "paired_gain" | "missed" | "extra" | "latency_ms" | "memory_mb";
  op: "gt" | "ge" | "lt" | "le" | "eq";
  value: number;
  repeat_trial?: number | null;
}

export interface ConditionResult extends Condition {
  source: "plan" | "candidate";
  before: number | null;
  actual: number | null;
  state: "untried" | "pending" | "unavailable" | "met" | "outside" | "split";
  pairs?: SeedScore[];
  count_score?: number | null;
  base_run?: number | null;
  run?: number | null;
}

export interface TrialScope {
  reason: "first" | "consult" | "requested" | "outside" | "unspecified" | "revisit" | "delegated";
  declined?: { id: string; reason: string | null };
  changes: string[];
  outside: string[];
  consult: string | null;
}

export interface Candidate {
  changes?: string[];
  consult?: string | null;
  basis?: { trial: number; call: number } | null;
  checks?: Condition[];
  aim: string;
  change: string;
  risk: string;
  criterion: string;
  curve?: {
    trial: number;
    seed?: number;
    series: CurveSeries;
    start_step: number;
    end_step: number;
    call: number;
  } | null;
}

export interface ThoughtSource {
  trial: number;
  name?: "trial_thresholds";
  cutoff?: number;
  type:
    | "trial_path"
    | "trial_facts"
    | "trial_card"
    | "trial_compare"
    | "trial_changes"
    | "run_evaluation"
    | "figure";
  call: number;
  write?: number;
  checks?: Pick<ConditionResult, "measure" | "state">[];
}

/** One version of a thought of the experiment (thoughts.py). */
export interface Thought {
  references?: (Pick<Paper, "paper_id" | "part" | "title" | "source" | "kind" | "page"> & {
    call: number;
    reason: string;
  })[];
  id: number;
  number: number;
  hypothesis: string;
  candidate?: Candidate;
  candidate_plan?: number;
  expected?: number | null;
  check: string;
  state: "open" | "testing" | "supported" | "refuted" | "held";
  result: string | null;
  readings?: { tests: number[]; sources: ThoughtSource[] };
  assessment_issue?:
    | "unknown"
    | "no_linked_test"
    | "test_unread"
    | "checks_unread"
    | "incomplete"
    | "checks_not_met";
  trials: number[];
  written_by: string;
  written_at: string;
  /** How many times it was written (its history: read with all=true). */
  writes?: number;
}


export type ShelfUse =
  | "classifier"
  | "backbone"
  | "detector"
  | "segmenter"
  | "encoder"
  | "autoencoder"
  | "reader";

/** A model of the shelf a program can load: its weights' published number with what it is. */
export interface ShelfModel {
  /** In an experiment: how its task uses it. */
  as?: ShelfUse;
  /** Each task's use of it, by the task's kind. */
  uses: Record<string, ShelfUse>;
  name: string;
  library: string;
  params_m: number;
  score: number;
  score_of:
    | "imagenet_top1"
    | "coco_box_ap"
    | "coco_mask_ap"
    | "lvis_mask_ap_zero_shot"
    | "imagenet_linear"
    | "imagenet_real_linear"
    | "imagenet_zero_shot"
    | "imagenet_psnr"
    | "ppocr_v6_det_hmean"
    | "ppocr_v6_rec_accuracy"
    | "got_document_f1"
    | "omnidocbench_v15"
    | "olmocr_bench";
  px: number;
  source: string;
  /** Its licence and where it says so: only those that allow commercial use. */
  license: string;
  /** What it is and what it is good or weak at, for a person choosing (both languages). */
  note: { ja: string; en: string };
  load: string;
  /** Its state now (the shelf is kept in the records): being checked, usable, failed, off. */
  state: ShelfState;
  /** Why it is in its state (a failed check's error, why it was taken off). */
  why?: string | null;
  added_by?: string;
  added_at?: string;
}

export interface Paper {
  paper_id: string;
  title: string;
  kind: "paper" | "memo";
  source: string;
  keywords: string;
  parts: number;
  skipped: number;
  page: number | null;
  part: number;
  total: number;
  text?: string;
  preview?: string;
}

/** A worker's show, checked and counted by the server. */
export interface Shown {
  type: ObjectType;
  id: string | null;
  where: Record<string, string | number | boolean | string[]>;
  count: number;
  title: string;
}

/** A set of one type (GET /objects/{type}). */
export interface ObjectSet<T = unknown> {
  type: ObjectType;
  where: Shown["where"];
  id: string | null;
  count: number;
  items: T[];
}
