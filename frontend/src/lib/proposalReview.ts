import type {
  ConditionResult,
  CurveSeries,
  PlanContent,
  SeedScore,
  TrialPath,
  Thought,
  TrialUse,
  TrialEffect,
  TrialScope,
} from "@/api/types";
import { smooth } from "./chart";

export type Point = [number, number];
export interface Trace {
  trial: number;
  call: number | null;
  run?: number | null;
  seed?: number | null;
  from_zero?: { step: number; initial: number; latest: number; difference: number } | null;
  milestones?: { kind: "start" | "end" | "high" | "low"; step: number; value: number }[];
  model: string | null;
  metric: string;
  fit_metric: string | null;
  mean: number | null;
  images: { used: number; holdout: number; val_select: number } | null;
  untrained: boolean | null;
  selection_counts?: { step: number; found: number; missed: number; extra: number }[];
  points: Point[];
  classes: { class: string; wrong: number; extra: number }[];
}
export type Cursor = { call: number | null; trial: number; step: number; from_step?: number };
type Readout = Cursor & { value: number };
type Simultaneous = {
  epoch: number | null;
  lr: Record<string, number>;
  values: Partial<Record<CurveSeries, number>>;
};
export interface Review {
  scope?: TrialScope | null;
  checks?: ConditionResult[];
  plan: number | null;
  goal: string | null;
  metric: string;
  target: number | null;
  limits: PlanContent["limits"];
  thought: Thought | null;
  expected: "up" | "down" | null;
  reason: string;
  expectation: string | null;
  series: CurveSeries | null;
  available: CurveSeries[];
  point: Readout | null;
  from_point?: Readout | null;
  cited?: {
    call: number;
    trial: number;
    series: CurveSeries;
    start_step: number;
    end_step: number;
    start_value: number;
    end_value: number;
  } | null;
  missing_point: boolean;
  at_step?: Simultaneous | null;
  at_start?: Simultaneous | null;
  sources: Trace[];
  comparisons?: { call: number; metric: string; sides: { trial: number; mean: number }[] }[];
  unavailable: number[];
  later: TrialEffect | null;
  related: Thought[];
  same_interval?: number[];
}

/** A single run's curve never stands in for the control mean. */
export function reviewBaseline(review: Review, base: number | null) {
  if (base == null) return null;
  const { later, metric } = review;
  const measured = later?.base === base ? later.base_mean : null;
  const archived =
    review.sources.find((s) => s.trial === base && s.metric === metric)?.mean ??
    review.comparisons
      ?.filter((r) => r.metric === metric)
      .flatMap((r) => r.sides)
      .find((s) => s.trial === base)?.mean;
  const pairs = review.checks?.find((c) => c.measure === "paired_gain")?.pairs;
  if (measured != null || archived != null) return measured ?? archived;
  if (!pairs?.length || pairs.some((p) => p.before == null)) return null;
  return pairs.reduce((n, p) => n + p.before!, 0) / pairs.length;
}

export type Evidence = Pick<
  Review,
  | "series"
  | "available"
  | "point"
  | "from_point"
  | "cited"
  | "at_start"
  | "at_step"
  | "missing_point"
  | "sources"
  | "unavailable"
  | "comparisons"
>;
export type Idea = Thought & { evidence?: Evidence };
export type ChartReview = Evidence &
  Pick<Review, "thought"> &
  Partial<Pick<Review, "reason" | "later" | "target">>;

export interface LearningFigure {
  trial: number;
  against: number | null;
  seed?: number | null;
  by_seed?: SeedScore[];
  seed_order?: number[];
  target: number | null;
  choices: number[];
  observation: Evidence & {
    linked?: { write: number; thought: number; call: number; plan: number }[];
    reopen?: Record<string, ReturnType<typeof proposalWhere>>;
  };
}

export function rangeWhere(focus?: Cursor) {
  return focus
    ? {
        ...(focus.call != null ? { curve_call: focus.call, curve_trial: focus.trial } : {}),
        step: focus.step,
        ...(focus.from_step != null ? { from_step: focus.from_step } : {}),
      }
    : {};
}

export function learningWhere(
  trial: number,
  against?: number | null,
  series?: CurveSeries,
  focus?: Cursor,
  seed?: number | null,
  relativeTo?: number,
) {
  const primary = focus?.trial ?? trial;
  const other = primary === trial ? against : trial;
  return {
    name: "trials_curve",
    trial: primary,
    ...(other != null && other !== primary ? { against: other } : {}),
    ...(relativeTo != null && other != null && (relativeTo === primary || relativeTo === other)
      ? { relative_to: relativeTo }
      : {}),
    ...(seed != null ? { seed } : {}),
    ...(series ? { series } : {}),
    ...rangeWhere(focus),
  };
}

export function ideaWhere(
  thought: Thought,
  series = thought.candidate?.curve?.series,
  focus?: Cursor,
) {
  return {
    write: thought.id,
    ...(series ? { series } : {}),
    ...rangeWhere(focus),
  };
}

export function proposalWhere(
  proposal: string,
  series?: CurveSeries,
  focus?: Cursor,
  edit?: string,
) {
  return {
    name: "trial_program",
    proposal,
    ...(edit ? { edit } : {}),
    ...(series ? { series } : {}),
    ...rangeWhere(focus),
  };
}

/** A cited interval stays visible when a person selects another measurement. */
export function reviewFocus(review: Evidence): Cursor | null {
  if (review.missing_point) return null;
  if (review.point) return { ...review.point, from_step: review.from_point?.step };
  const cited = review.cited;
  return cited
    ? { step: cited.end_step, from_step: cited.start_step, call: cited.call, trial: cited.trial }
    : null;
}

/** Clicking a value that was measured only at the end selects that single value. */
export function cursorForSeries(review: Evidence, key: CurveSeries): Cursor | undefined {
  const p = review.point;
  if (!p) return;
  const haveStart = review.at_start?.values[key] != null;
  return {
    trial: p.trial,
    call: p.call,
    step: p.step,
    from_step: haveStart ? review.from_point?.step : undefined,
  };
}

export function selectRange(a: Cursor, b: Cursor): Cursor {
  if (a.trial !== b.trial || a.call !== b.call || a.step === b.step) return b;
  return {
    call: a.call,
    trial: a.trial,
    step: Math.max(a.step, b.step),
    from_step: Math.min(a.step, b.step),
  };
}

/** One column represents exactly one step for every row. Missing measurements stay blank. */
export function milestoneSteps(rows: Trace[], focus: Cursor | null) {
  if (focus?.from_step != null) return [focus.from_step, focus.step];
  const primary = rows.find((r) => r.trial === focus?.trial) ?? rows.find((r) => r.points.length);
  if (!primary) return [];
  const steps = new Set<number>();
  if (focus) steps.add(focus.step);
  for (const row of [primary, ...rows]) {
    const chronological = row.milestones ?? [];
    for (const kind of ["start", "end", "low", "high"]) {
      const point = chronological.find((p) => p.kind === kind);
      if (point && steps.size < 4) steps.add(point.step);
    }
  }
  return [...steps].sort((a, b) => a - b);
}

export function stepTicks(steps: number[], max: number, peaks: number[] = []) {
  if (steps.length <= 1) return steps;
  const start = steps[0],
    end = steps.at(-1)!;
  const spacing = (end - start) / Math.max(1, max - 1);
  const ticks = [start];
  let index = 0;
  for (let i = 1; i < max - 1; i++) {
    const aim = start + i * spacing;
    while (
      index + 1 < steps.length &&
      Math.abs(steps[index + 1] - aim) < Math.abs(steps[index] - aim)
    )
      index++;
    const x = steps[index];
    if (x - ticks.at(-1)! >= spacing * 0.7 && end - x >= spacing * 0.7) ticks.push(x);
  }
  const important = new Set(peaks.filter((step) => steps.includes(step)));
  return [...new Set([...ticks, end, ...important])]
    .filter((t) => important.has(t) || ![...important].some((p) => Math.abs(t - p) < spacing * 0.7))
    .sort((a, b) => a - b);
}

/** Magnify the recorded interval or the measurements nearest a single step.
 * Both trials share a step axis. Never fill a gap with a neighbour's value. */
export function traceWindow(rows: Trace[], focus: Cursor | null) {
  if (!focus || !rows.some((row) => row.points.length > 24)) return;
  const active = rows.find((r) => r.trial === focus.trial);
  if (!active) return;
  const at = active.points.findIndex(([x]) => x === focus.step);
  if (at < 0) return;
  const steps = Array.from(new Set(rows.flatMap((row) => row.points.map(([step]) => step)))).sort(
    (a, b) => a - b,
  );
  const start = focus.from_step;
  if (start != null && !active.points.some(([step]) => step === start)) return;
  const index = steps.indexOf(focus.step);
  const left = Math.max(0, Math.min(index - 6, steps.length - 13));
  const first = start ?? steps[left],
    last = start == null ? steps[left + 12] : focus.step;
  if (first >= last || (first === steps[0] && last === steps.at(-1))) return;
  return {
    first,
    last,
    previous: active.points[at - 1]?.[0],
    next: active.points[at + 1]?.[0],
    rows: rows.map((row) => ({
      ...row,
      points: row.points.filter(([x]) => x >= first && x <= last),
    })),
  };
}

export function traceScale(traces: Trace[]) {
  const points = traces.flatMap((s) => s.points);
  if (!points.length) return null;
  const steps = [...new Set(points.map(([x]) => x))].sort((a, b) => a - b);
  const first = steps[0],
    last = steps.at(-1)!;
  const ys = points.map(([, y]) => y);
  let lo = ys[0],
    hi = ys[0];
  for (const value of ys) {
    lo = Math.min(lo, value);
    hi = Math.max(hi, value);
  }
  const pad = hi === lo ? Math.max(0.0001, Math.abs(hi) * 0.02) : (hi - lo) * 0.12;
  const x = (step: number) => (last === first ? 0.5 : (step - first) / (last - first));
  const y = (value: number) => (hi + pad - value) / (hi - lo + 2 * pad);
  return { steps, lo, hi, x, y };
}

/** Keep each trial's usual color when possible. A pair must also be legible by shape.
 * Sort before assigning so reversing the comparison cannot swap these marks. */
export function traceStyles(rows: Trace[]) {
  const trials = [...new Set(rows.map((r) => r.trial))].sort((a, b) => a - b);
  const colors = new Set<number>();
  const marks = new Map<number, { color: string; square: boolean }>();
  for (const trial of trials) {
    let index = (trial - 1) % 8;
    while (colors.size < 8 && colors.has(index)) index = (index + 1) % 8;
    colors.add(index);
    const square =
      trials.length === 2 && trial !== trials[0] ? trials[0] % 2 !== 0 : index % 2 === 1;
    marks.set(trial, { color: `var(--chart-${index + 1})`, square });
  }
  return (row: Trace) => marks.get(row.trial)!;
}

/** Merge markers at exactly the same recorded point, never rounded or smoothed scores. */
export function traceMarkers(rows: Trace[], steps: (number | null | undefined)[]) {
  const groups = new Map<string, { x: number; y: number; rows: Trace[] }>();
  for (const row of rows) {
    for (const [x, y] of row.points) {
      if (row.points.length > 24 && !steps.includes(x)) continue;
      const key = `${x}/${y}`;
      const group = groups.get(key);
      if (group) group.rows.push(row);
      else groups.set(key, { x, y, rows: [row] });
    }
  }
  return Array.from(groups.values());
}

/** A display guide only. The source, marker, value and saved selection always use the raw step. */
export function lossTrend(row: Trace): Trace {
  if (row.points.length <= 24) return row;
  const values = smooth(row.points.map((p) => p[1]));
  return { ...row, points: row.points.map(([x], i) => [x, values[i]]) };
}

/** Pick the recorded step along x first, then the nearest trace at that step. */
export function closestPoint(traces: Trace[], fx: number, fy: number, scale = traceScale(traces)) {
  let best: Cursor | undefined;
  let dx = Infinity;
  let dy = Infinity;
  if (scale)
    for (const row of traces) {
      for (const [step, value] of row.points) {
        const x = Math.abs(scale.x(step) - fx);
        if (x > dx) continue;
        const y = Math.abs(scale.y(value) - fy);
        if (x < dx || y < dy) {
          best = { call: row.call, trial: row.trial, step };
          dx = x;
          dy = y;
        }
      }
    }
  return best;
}

/** Resolve references in the server's order. Relationships are owned by trial_path. */
export function nextIdeas(path: Pick<TrialPath, "uses" | "read_by" | "options">) {
  const links = new Map(
    path.uses
      .filter((u): u is TrialUse & { proposal: NonNullable<TrialUse["proposal"]> } => !!u.proposal)
      .map((u) => [u.proposal.id, u]),
  );
  const writes = new Map(path.read_by.map((w) => [w.id, w]));
  return {
    proposals: (path.options?.proposals ?? []).flatMap((id) => links.get(id) ?? []),
    ideas: (path.options?.ideas ?? []).flatMap((id) => writes.get(id) ?? []),
  };
}

export function byInterval(review: Pick<Review, "related" | "same_interval">) {
  const match = new Set(review.same_interval);
  return {
    same: review.related.filter((w) => match.has(w.id)),
    others: review.related.filter((w) => !match.has(w.id)),
  };
}
