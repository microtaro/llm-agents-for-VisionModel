import type { Route } from "./route";

interface Counts {
  cutoff: number;
  found: number;
  missed: number;
  extra: number;
}

export interface CountLimits {
  max_missed?: number;
  max_extra?: number;
}

interface Bounds {
  gt: number | null;
  le: number | null;
}

// A common cutoff is allowed only where every horizontal band overlaps.
// Keep the exact exclusive/inclusive limits for verification, even on ties.
export function thresholdBands(figure: ThresholdFigure) {
  if (!figure.common || figure.common.state === "unavailable") return [];
  const rows = [
    ...figure.runs.map((run) => ({ seed: run.seed, bounds: run.bounds })),
    { seed: null, bounds: figure.common },
  ];
  const values = [
    figure.cutoff,
    ...rows.flatMap(({ bounds }) => (bounds ? [bounds.gt ?? 0, bounds.le ?? 0] : [])),
  ];
  const lo = Math.max(0, Math.floor(Math.min(...values) * 10 - 0.2) / 10);
  const hi = Math.min(1, Math.ceil(Math.max(...values) * 10 + 0.2) / 10);
  const pos = (value: number) => (100 * (value - lo)) / (hi - lo);
  return rows.flatMap(({ seed, bounds }) => {
    if (!bounds) return [];
    const left = pos(bounds.gt ?? 0);
    const right = pos(bounds.le ?? 0);
    return [
      {
        seed,
        lo,
        hi,
        bounds,
        marker: pos(figure.cutoff),
        left: Math.min(left, right),
        width: Math.abs(right - left),
        possible: bounds.le != null && (bounds.gt == null || bounds.gt < bounds.le),
      },
    ];
  });
}

export interface ThresholdFigure {
  trial: number;
  count_score: number;
  cutoff: number;
  images: number;
  iou: number;
  limits?: CountLimits;
  common?:
    | ({ state: "possible"; at_cutoff: boolean; example: number } & Bounds)
    | ({ state: "none" } & Bounds)
    | { state: "unavailable" };
  runs: {
    run: number;
    seed: number;
    status: string | null;
    missing?: string;
    points?: Counts[];
    bounds?: Bounds;
  }[];
}

export function thresholdsRoute(
  experimentId: string,
  trial: number,
  cutoff?: number,
  limits?: CountLimits,
): Route {
  return {
    screen: "objects",
    type: "figure",
    id: null,
    experimentId,
    where: { name: "trial_thresholds", trial, ...(cutoff != null ? { cutoff } : {}), ...limits },
    title: "",
  };
}

// Each column keeps its own fixed cutoff as the reference. Missing runs
// occupy their own column so they can never look like zero errors.
export function thresholdRows(figure: ThresholdFigure) {
  const points = figure.runs.flatMap((run) => run.points ?? []);
  const cutoffs = Array.from(new Set(points.map((p) => p.cutoff))).sort((a, b) => a - b);
  const scales = {
    missed: Math.max(1, ...points.map((p) => p.missed)),
    extra: Math.max(1, ...points.map((p) => p.extra)),
  };
  return cutoffs.map((cutoff) => ({
    cutoff,
    fixed: cutoff === figure.count_score,
    selected: cutoff === figure.cutoff,
    unchanged:
      cutoff !== figure.count_score &&
      cutoff !== figure.cutoff &&
      figure.runs.every((run) => {
        if (!run.points) return true;
        const fixed = run.points.find((p) => p.cutoff === figure.count_score);
        const at = run.points.find((p) => p.cutoff === cutoff);
        return fixed && at && fixed.missed === at.missed && fixed.extra === at.extra;
      }),
    runs: figure.runs.map((run) => {
      const fixed = run.points?.find((p) => p.cutoff === figure.count_score);
      const at = run.points?.find((p) => p.cutoff === cutoff);
      if (!at || !fixed) return null;
      const column = (key: "missed" | "extra") => {
        const cap = figure.limits?.[`max_${key}`];
        return {
          count: at[key],
          diff: at[key] - fixed[key],
          width: (100 * at[key]) / scales[key],
          reference: (100 * fixed[key]) / scales[key],
          ...(cap == null ? {} : { met: at[key] <= cap }),
        };
      };
      return { missed: column("missed"), extra: column("extra"), found: at.found };
    }),
  }));
}
