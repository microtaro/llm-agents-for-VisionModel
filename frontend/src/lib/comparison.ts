import type { MeasuredOn, PairedEffects, SeedScore, TrialCard, TrialPath } from "@/api/types";
import type { Route } from "./route";

/** One scale for the whole table. A larger error count is a regression. */
export function effectRows(effects: PairedEffects) {
  const peak = Math.max(
    1,
    ...effects.rows.flatMap((row) => row.values.map((v) => (v ? Math.abs(v[1] - v[0]) : 0))),
  );
  return effects.rows.map((row) => ({
    ...row,
    cells: row.values.map((pair) => {
      if (!pair) return null;
      const [before, after] = pair;
      const diff = after - before;
      const gain = effects.kind === "errors" ? -diff : diff;
      return { before, after, diff, gain, width: (50 * Math.abs(diff)) / peak };
    }),
  }));
}

export type Cost = "latency_ms" | "memory_mb";
export type Representative = Pick<
  NonNullable<TrialPath["measured"]>,
  "counts" | "count_score" | "seed" | "run"
> & {
  model: string | null;
  usage: NonNullable<TrialCard["usage"]>;
};
interface Side {
  mean: number;
  spread: number | null;
  representative: Representative;
  by_size?: BySize;
}
export interface Comparison {
  numbers: [number, number];
  by_seed?: SeedScore[];
  seed_order?: [number, number];
  cost: Cost;
  metric: string;
  missing?: string;
  a: Side;
  b: Side;
  diff: number;
  outcome: "better" | "within" | "worse";
  paired: { interval95: [number, number]; runs: [number, number] };
}
type Point = Pick<TrialCard, "trial" | "mean" | "usage">;

export function startingPair(paths: Pick<TrialPath, "trial" | "card">[], trial?: number) {
  const scored = paths.filter((p) => p.card.mean !== null);
  const a = scored.find((p) => p.trial === trial);
  if (!a) return null;
  const others = scored.filter((p) => p.trial !== trial);
  const b = others.find((p) => p.trial === a.card.base) ?? others.at(-1);
  return b ? { a: a.trial, b: b.trial } : null;
}

export function comparisonRoute(
  experimentId: string,
  a: number,
  b: number,
  cost: Cost = "latency_ms",
  sizes = false,
): Route {
  return {
    screen: "objects",
    experimentId,
    type: "trial_compare",
    id: null,
    where: { a, b, cost, ...(sizes ? { by_size: true } : {}) },
    title: "",
  };
}

/** Only plot measured numbers. Keep zero distinct from missing. */
export function costPlot(cards: Point[], cost: Cost) {
  const points = cards.flatMap((card) => {
    const x = card.usage?.[cost],
      y = card.mean;
    return x != null && y != null && Number.isFinite(x) && Number.isFinite(y)
      ? [{ trial: card.trial, x, y }]
      : [];
  });
  if (!points.length) return null;
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  const maxX = Math.max(...xs, 1e-3);
  const top = Math.max(...ys),
    bottom = Math.min(...ys);
  const pad = Math.max((top - bottom) * 0.12, 0.0001);
  const low = bottom - pad,
    high = top + pad;
  return {
    maxX,
    low,
    high,
    points: points.map((p) => ({
      ...p,
      left: (100 * p.x) / maxX,
      top: (100 * (high - p.y)) / (high - low),
    })),
  };
}

// Matching device labels do not establish identical test conditions.
export function deviceKey(on?: MeasuredOn | null) {
  if (!on) return null;
  if (on.device === "cuda") return on.gpu ? `cuda:${on.gpu}` : null;
  return on.threads != null ? `cpu:${on.threads}` : null;
}

export interface BySize {
  missing?: string;
  categories?: string[];
  series?: { key: string; points: { x: string; y: number }[] }[];
}
export function bandCounts(bands: BySize, size: string) {
  const get = (key: string) =>
    bands.series?.find((s) => s.key === key)?.points.find((p) => p.x === size)?.y;
  const found = get("found"),
    missed = get("missed");
  return found == null || missed == null ? null : { missed, total: found + missed };
}
