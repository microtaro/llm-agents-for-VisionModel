// One checked pair of val_select results. The URL, shown object and worker all
// use trial_changes and exactly the same conditions (definition 23).
import type { GridBox } from "@/components/charts";
import type { Route } from "./route";

export interface ImageResult {
  sha: string;
  errors: number;
  confidence?: number;
  actual?: string;
  predicted?: string;
  missed?: string;
  extra?: string;
  size?: [number, number];
  boxes?: (GridBox & { candidate?: string })[];
  values?: { field: string; text: string; score: number }[];
}

export interface ExpectedRow {
  comparison?: { trial: number; against: number; image: string; category: "expected" } | null;
  sha: string;
  change: string;
  base: ImageResult | null;
  trial: ImageResult | null;
  came: "fewer" | "same" | "more" | null;
}

/** These are recorded results. Never stand a reference in for a missing outcome. */
export function expectedSides(row: ExpectedRow, base?: number | null, trial?: number | null) {
  const sides: { trial: number; result: ImageResult }[] = [];
  if (base != null && row.base) sides.push({ trial: base, result: row.base });
  if (trial != null && row.trial) sides.push({ trial, result: row.trial });
  return sides;
}

export const categories = ["more", "fewer", "changed", "confidence", "same"] as const;
export type Change = (typeof categories)[number];
export type Filter = Change | "expected" | "all";
interface Region {
  pixels: number;
  mask: GridBox["mask"];
}
export interface PicturePair {
  confidence?: [number, number][];
  before: ImageResult;
  after: ImageResult;
  regions?: { added: Region; removed: Region };
}
export interface Example {
  name: string;
  sha: string;
  before: number;
  after: number;
  category: Change;
  expected: string | null;
}
export interface Changes {
  trial: number;
  against: number;
  seed?: number | null;
  seeds?: [number, number];
  choices?: number[];
  missing?: string;
  category: Filter;
  task: string;
  threshold: number | null;
  runs: [number, number];
  total: number;
  objects: ({ found: number; missed: number; extra: number } | null)[];
  errors: [number, number];
  count: number;
  counts: Record<Exclude<Filter, "all">, number>;
  outside_more: number | null;
  examples: Example[];
  at?: number;
  previous?: string | null;
  next?: string | null;
  detail?: PicturePair;
}

export const colors: Record<Change, string> = {
  more: "var(--chart-8)",
  fewer: "var(--chart-3)",
  changed: "var(--chart-1)",
  confidence: "var(--chart-7)",
  same: "var(--unprocessed)",
};
export function selectedExample(changes: Changes) {
  return changes.detail
    ? changes.examples.find((e) => e.sha === changes.detail?.after.sha)
    : changes.examples[0];
}

export function selectionRoute(
  experimentId: string,
  pair: Pick<Changes, "trial" | "against" | "seed">,
  category: Filter,
  image?: string,
): Route {
  return {
    screen: "objects",
    experimentId,
    type: "trial_changes",
    id: null,
    title: "",
    where: {
      trial: pair.trial,
      against: pair.against,
      category,
      ...(pair.seed != null ? { seed: pair.seed } : {}),
      ...(image ? { image } : {}),
    },
  };
}

export function changeKey(key: string, element: EventTarget | null, changes: Changes) {
  if (
    !(element instanceof HTMLElement) ||
    element.isContentEditable ||
    element.closest("textarea,input,select,[role=separator],aside,[role=dialog]")
  )
    return;
  return key === "ArrowLeft" ? changes.previous : key === "ArrowRight" ? changes.next : null;
}

export function errorTone(before: number, after: number) {
  return after > before
    ? "text-failed"
    : after < before
      ? "text-annotated-ink"
      : "text-muted-foreground";
}
