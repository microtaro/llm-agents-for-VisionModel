import type { TrialPath } from "@/api/types";
import type { FlowPart } from "./address";
import { examplePhotos, selectionSummary } from "./experimentReading";
import type { Desk, Gallery } from "./workspace";
import type { Trace } from "./proposalReview";

/** Keep the agent and the diagram on the same available subject. */
export function activeFlow(d: Desk) {
  const { part, tab, area, compare } = d.route;
  if (!d.path?.measured || tab !== "experiment" || (area && area !== "overview") || compare) return;
  if (d.path.measured.untrained && (part === "learning" || part === "input")) return;
  return part;
}

/** Opening a fold is a selection within the trial. A visit to a measurement
 * can then restore this fold, the photo and the run with Back. */
export function flowSelection(d: Desk, part: FlowPart, image?: string, finalStep?: number) {
  const open = d.route.part !== part;
  return {
    screen: "experiment" as const,
    tab: "experiment" as const,
    experimentId: d.route.experimentId,
    report: d.route.report,
    seed: d.route.seed,
    trial: d.trial,
    area: "overview" as const,
    step: open && part === "learning" ? finalStep : undefined,
    part: open ? part : undefined,
    image: open && part === "model" ? (image ?? d.route.image) : d.route.image,
  };
}

export function flowPhoto(d: Desk, gallery: Gallery) {
  if (gallery.missing) return;
  if (d.route.image) return gallery.images.find((row) => row.sha === d.route.image);
  return examplePhotos(d, gallery)[0]?.row;
}

function runCounts(path: TrialPath, seed?: number) {
  const run = path.measured;
  if (seed != null && seed !== run?.seed && !run?.same_output_summary) return;
  return run?.counts ?? undefined;
}

/** Scores are trial means. Counts are observations from the displayed run.
 * Empty or incompatible observations must not produce a numeric delta. */
export function flowResults(d: Desk) {
  const path = d.path!;
  const base = selectionSummary(d)?.compared ? d.base : undefined;
  const seed = d.route.seed;
  const after = runCounts(path, seed);
  const before =
    base &&
    base.measured?.count_score != null &&
    base.measured.count_score === path.measured?.count_score
      ? runCounts(base, seed)
      : undefined;
  const measure = path.card.mean;
  const rows = (after ? (["missed", "extra"] as const) : []).map((key) => ({
    key,
    a: before?.[key],
    b: after![key],
    delta: before ? after![key] - before[key] : undefined,
  }));
  return {
    base,
    before,
    counts: after,
    rows: [
      ...rows,
      ...(measure != null
        ? [
            {
              key: "score" as const,
              a: base?.card.mean ?? undefined,
              b: measure,
              delta:
                base && base.trial === path.card.base ? (path.card.diff ?? undefined) : undefined,
            },
          ]
        : []),
    ],
  };
}

/** Plot each series on its own labelled y scale. Use the same step axis for
 * the panels, including irregularly spaced and missing observations. */
export function learningSeries(trace: Trace) {
  const scores = trace.points.map(([step, value]) => ({ step, value }));
  const counts = trace.selection_counts ?? [];
  const lines = [
    ...(["missed", "extra"] as const).map((key) => ({
      key,
      points: counts.map((row) => ({ step: row.step, value: row[key] })),
    })),
    { key: "score" as const, points: scores },
  ].filter((line) => line.points.length);
  const steps = Array.from(new Set(lines.flatMap((line) => line.points.map((p) => p.step)))).sort(
    (a, b) => a - b,
  );
  const first = steps[0],
    last = steps.at(-1)!;
  const xAt = (step: number) => (first === last ? 50 : 2 + (96 * (step - first)) / (last - first));
  return {
    steps,
    xAt,
    lines: lines.map(({ key, points }) => {
      const ys = points.map((p) => p.value);
      const low = key === "score" ? Math.min(...ys) : 0,
        high = Math.max(...ys);
      return {
        key,
        low,
        high,
        points: points.map((p) => ({
          ...p,
          x: xAt(p.step),
          y: high === low ? 25 : 44 - (38 * (p.value - low)) / (high - low),
        })),
      };
    }),
  };
}
