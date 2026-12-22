import { t } from "@/i18n";

/** How a trial came out against its base (the server's facts._outcome). */
export type Outcome =
  | "first"
  | "better"
  | "worse"
  | "within"
  | "base_unscored"
  | "base_other_scoring"
  | "other_scoring"
  | "failed"
  | "going";

export interface MapSeries {
  key: string;
  x: number;
  points: { y: number }[];
  mean: number | null;
  base: number | null;
  outcome: Outcome;
  /** The worker's expected way against the base (definition 6); none: nothing expected. */
  expected: "up" | "down" | null;
  best: boolean;
  /** The plan's target when it was decided (none: no target then). */
  target?: number | null;
}

export interface MapTrial {
  trial: number;
  /** Its place from the left, 0 for the first trial written. */
  at: number;
  values: number[];
  /** null: no score; it is told by its outcome on the lane under the axis. */
  mean: number | null;
  outcome: Outcome;
  expected: "up" | "down" | null;
  best: boolean;
  target: number | null;
}

/** From a scored trial's mean to the mean of a trial that changes it. */
export interface MapLine {
  from: number;
  to: number;
}

export function mapOf(series: MapSeries[]): { trials: MapTrial[]; lines: MapLine[] } {
  const ordered = [...series].sort((a, b) => a.x - b.x);
  const trials = ordered.map((s, at) => ({
    trial: s.x,
    at,
    values: s.points.map((p) => p.y),
    mean: s.mean,
    outcome: s.outcome,
    expected: s.expected ?? null,
    best: s.best,
    target: s.target ?? null,
  }));
  const scored = new Map(trials.filter((tr) => tr.mean !== null).map((tr) => [tr.trial, tr]));
  const lines = ordered
    .filter((s) => s.base !== null && s.mean !== null && scored.has(s.base))
    .map((s) => ({
      from: scored.get(s.base as number)!.at,
      to: trials.find((tr) => tr.trial === s.x)!.at,
    }));
  return { trials, lines };
}

/** The worker's expected way, hollow beside the outcome's filled sign. */
export const EXPECTED_SIGN = { up: "△", down: "▽" } as const;

/** The mark of each outcome: a short sign on the map and its color's token. */
export const OUTCOME_MARK: Record<Outcome, { sign: string; color: string }> = {
  first: { sign: "●", color: "var(--muted)" },
  better: { sign: "▲", color: "var(--annotated)" },
  worse: { sign: "▼", color: "var(--failed)" },
  within: { sign: "≈", color: "var(--muted)" },
  base_unscored: { sign: "?", color: "var(--muted)" },
  base_other_scoring: { sign: "≠", color: "var(--muted)" },
  other_scoring: { sign: "≠", color: "var(--muted)" },
  failed: { sign: "×", color: "var(--failed)" },
  going: { sign: "…", color: "var(--processing)" },
};

/** A thought not checked yet that says what it expects: the plan ahead. */
export interface Ahead {
  thought: number;
  hypothesis: string;
  expected: number;
  state: string;
  /** The latest trial that checks it (the trial's thought); none: none yet. */
  trial: number | null;
}

export interface AheadMark extends Ahead {
  /** Its place from the left: its trial's when one checking it is on the map. */
  at: number;
}


export function aheadOf(
  trials: MapTrial[],
  ahead: Ahead[],
): { marks: AheadMark[]; places: number } {
  const atOf = new Map(trials.map((tr) => [tr.trial, tr.at]));
  let next = trials.length;
  const marks = ahead.map((a) => {
    const at = a.trial === null ? undefined : atOf.get(a.trial);
    return { ...a, at: at ?? next++ };
  });
  return { marks, places: next };
}

/** The target at each place: the one each trial was decided under, the plan's now past them. */
export function targetsOf(
  trials: MapTrial[],
  places: number,
  now: number | null,
): (number | null)[] {
  return Array.from({ length: places }, (_, at) => (at < trials.length ? trials[at].target : now));
}

/** A write of a thought, after the trial whose result came last before it (none: before any). */
export interface Replan {
  thought: number;
  after: number | null;
  change: string;
  expected: number | null;
  before: number | null;
  at: string;
}

const value = (v: number | null) => (v === null ? "—" : String(Number(v.toFixed(3))));

/** How the plan ahead changed, one line for each result it followed (in order): the thoughts
 * added, judged, or given another expectation. A write that changed none of these is left out. */
export function replanTexts(replans: Replan[]): string[] {
  const groups: { after: number | null; words: string[] }[] = [];
  for (const r of replans) {
    if (r.change === "rewritten") continue;
    const words =
      r.change === "added"
        ? t(r.expected === null ? "map.replan.added" : "map.replan.addedExpected", {
            thought: r.thought,
            expected: value(r.expected),
          })
        : r.change === "expected"
          ? t("map.replan.expected", {
              thought: r.thought,
              before: value(r.before),
              expected: value(r.expected),
            })
          : t(`map.replan.${r.change}`, { thought: r.thought });
    const last = groups.at(-1);
    if (last && last.after === r.after) last.words.push(words);
    else groups.push({ after: r.after, words: [words] });
  }
  return groups.map((g) =>
    g.after === null
      ? t("map.replan.before", { changes: g.words.join(t("text.list")) })
      : t("map.replan.after", { trial: g.after, changes: g.words.join(t("text.list")) }),
  );
}
