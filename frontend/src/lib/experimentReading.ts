import { timelinePoints } from "./address";
import type { Desk } from "./workspace";
import type { Trace } from "./proposalReview";

/** An interpretation belongs to one pair at one milestone. A newly written
 * account must never change what a historical report says. */
export function accountFor(d: Desk) {
  if (d.route.tab === "report") return d.report;
  if (!d.trial || d.route.compare) return;
  return [...d.reports]
    .reverse()
    .find(
      (r) =>
        (!d.route.report || r.number <= d.route.report) &&
        r.trial === d.trial &&
        (r.against ?? undefined) === d.against &&
        r.reading,
    );
}

/** A worker can cite a single photo in show without duplicating its comment in
 * examples. Preserve that photo only on the exact pair and representative runs.
 * A different seed remains accessible through the unmodified original show. */
export function citedPhoto(d: Desk) {
  const account = accountFor(d);
  const shown = account?.shown;
  if (!shown || !(shown.type === "gallery" || shown.type === "trial_changes")) return;
  const w = shown.where;
  if (
    w.trial !== d.trial ||
    (w.against ?? undefined) !== d.against ||
    typeof w.image !== "string" ||
    !/^[a-f0-9]{64}$/.test(w.image)
  )
    return;
  const matching = (seed: number | undefined) =>
    d.path?.measured?.seed === seed && (!d.base || d.base.measured?.seed === seed);
  if (w.seed != null && (typeof w.seed !== "number" || !matching(w.seed))) return;
  if (d.route.seed != null && !matching(d.route.seed)) return;
  return w.image;
}

/** Image notes refer to the recorded representative run. When a person
 * switches seeds, keep the original expectation but drop that observation. */
export function photoReading(
  d: Desk,
  sha: string,
  selection?: { points: number[]; original: boolean },
) {
  const account = accountFor(d);
  if (
    !account ||
    (d.route.seed != null &&
      (d.route.seed !== d.path?.measured?.seed ||
        (d.base && d.route.seed !== d.base.measured?.seed)))
  )
    return;
  if (account.shown?.where.image === sha && citedPhoto(d) !== sha) return;
  const recorded = account.shown?.where.image === sha ? account.shown.where.points : undefined;
  if (recorded != null) {
    if (
      typeof recorded !== "string" ||
      !selection ||
      timelinePoints(recorded).join() !== selection.points.join()
    )
      return;
  } else if (selection && !selection.original) return;
  const example = account.reading?.examples.find((e) => e.image === sha);
  const text = example?.finding ?? (sha === citedPhoto(d) ? account.message : null);
  if (text) return { text, number: account.number, example: !!example };
}

export function predictionScope(d: Desk) {
  const measured = d.path?.measured;
  const prediction = measured?.predictions;
  if (!d.path || !measured || !prediction?.only || d.path.card.scored <= 1) return;
  return measured.same_output_summary ? { all: d.path.card.scored } : { seed: measured.seed };
}

export function selectionWarning(d: Desk) {
  const after = d.path?.measured,
    before = d.base?.measured;
  // A measured warning is valid on another seed only if the saved summaries agree.
  const seed = d.route.seed;
  if (seed != null && seed !== after?.seed && !after?.same_output_summary) return;
  const predictions = after?.predictions;
  if (predictions?.only && predictions.total)
    return { kind: "constant", name: predictions.only, n: predictions.total } as const;
  if (
    after?.counts &&
    after.counts.found === 0 &&
    after.counts.missed > 0 &&
    after.count_score != null
  )
    return { kind: "missed", n: after.counts.missed, cut: after.count_score } as const;
  if (
    after?.counts &&
    (seed == null || seed === before?.seed || before?.same_output_summary) &&
    before?.counts?.missed === 0 &&
    before.counts.found > 0 &&
    before.count_score === after.count_score
  )
    return { kind: "floor" } as const;
}

/** Scores are attached to trials. An interval is evidence only for the
 * comparison actually computed by the server. A report may pick a sibling. */
export function selectionSummary(d: Desk) {
  const { path, base } = d;
  if (!path) return;
  const { card, measured } = path;
  const recorded = !!base && base.trial === card.base;
  const blocked =
    recorded && (card.outcome === "base_unscored" || card.outcome === "base_other_scoring");
  const compared = !!base && !blocked && base.card.mean != null && card.mean != null;
  const interval = compared && recorded ? card.interval95 : null;
  const explanation =
    card.mean == null || blocked
      ? card.outcome
      : interval && card.outcome === "within"
        ? "within"
        : undefined;
  const warning =
    card.mean == null ? undefined : selectionWarning({ ...d, base: compared ? base : undefined });
  return {
    compared,
    explanation,
    warning,
    scope:
      warning?.kind === "missed" && card.scored > 1 && measured
        ? measured.same_output_summary
          ? { all: card.scored }
          : { seed: measured.seed }
        : warning?.kind === "constant"
          ? predictionScope(d)
          : undefined,
    runs:
      card.runs > 1 || card.scored !== card.runs
        ? { scored: card.scored, total: card.runs }
        : undefined,
    untrained: measured?.untrained === true,
  };
}

/** Only the saved selection points of this run. No zero-padding and no
 * interpolation between checkpoints for maxima or the initial value. */
export function curveSummary(source: Trace) {
  const { points } = source;
  if (!points.length) return;
  const first = points[0],
    last = points[points.length - 1];
  const ys = points.map((p) => p[1]);
  const low = Math.min(...ys),
    high = Math.max(...ys);
  const dx = last[0] - first[0],
    dy = high - low;
  const coords = points.map(([x, y]) => [
    dx ? 10 + (280 * (x - first[0])) / dx : 150,
    dy ? 58 - (48 * (y - low)) / dy : 34,
  ]);
  const counts = source.selection_counts ?? [];
  const start = counts.find((c) => c.step === 0),
    end = counts.find((c) => c.step === last[0]);
  const interim = counts.filter((c) => c.step > 0 && c.step < last[0]);
  const peak = interim.length ? Math.max(...interim.map((c) => c.missed)) : null;
  return { first, last, coords, low, high, start, end, peak };
}

export function scoreText(metric: string, value: number) {
  return metric === "accuracy" ? Number((value * 100).toFixed(2)) + "%" : value.toFixed(4);
}

/** Include all cited choices, even an unsuccessful one. Never include a
 * trial that had not finished at the time covered by the report. */
export function reportedTrials(d: Desk) {
  const r = d.report;
  if (!r) return [];
  return d.paths.filter((p) => r.available.includes(p.trial) && r.trials.includes(p.trial));
}

/** An overview should lead to the same example as the question. Follow
 * explicit references first, then examples of different outcomes. */
export function examplePhotos(d: Desk, data: import("./workspace").Gallery) {
  const selected = new Set<string>();
  const cited = citedPhoto(d);
  const add = (sha?: string) => {
    if (sha && selected.size < 3 && data.images.some((i) => i.sha === sha)) selected.add(sha);
  };
  add(d.route.image);
  add(cited);
  for (const e of accountFor(d)?.reading?.examples ?? [])
    if (photoReading(d, e.image)) add(e.image);
  for (const sha of Object.keys(data.expected ?? {})) add(sha);
  for (const category of ["more", "fewer", "changed", "confidence", "same"])
    add(data.images.find((row) => row.category === category && !selected.has(row.sha))?.sha);
  for (const r of data.images) if (r.after > 0 && selected.size < 3) add(r.sha);
  for (const r of data.images) {
    if (selected.size === 3) break;
    add(r.sha);
  }
  return Array.from(selected, (sha) => ({
    row: data.images.find((item) => item.sha === sha)!,
    cited: sha === cited || !!photoReading(d, sha),
    expected: !!data.expected?.[sha],
  }));
}
