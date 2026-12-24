// The report defines the opening selection. A person may then compare any two
// trials explicitly. An unavailable output is never replaced with the best one.
import type { ObjectSet, Shown, TrialPath } from "@/api/types";
import { startingPair } from "./comparison";
import type { ImageResult } from "./imageChanges";
import {
  type GalleryFilter,
  type Page,
  type Workspace,
  type Section,
  type Route,
  parseRoute,
  isPlanObject,
  PAGES,
  whereQuery,
} from "./route";
import { useApi } from "./useApi";

export interface Reading {
  question: string;
  method: { area: "input" | "structure" | "learning" | "output"; title: string; detail: string }[];
  finding: string;
  limit: string | null;
  next: string | null;
  examples: { image: string; finding: string }[];
}
export interface Report {
  reading?: Reading | null;
  number: number;
  event: number | null;
  answer: number | null;
  at: string;
  plan_id: number;
  title: string | null;
  message: string | null;
  trial: number | null;
  against: number | null;
  trials: number[];
  available: number[];
  best: number | null;
  shown: Shown | null;
  reasons: string[];
}
export interface Desk {
  route: Workspace;
  paths: TrialPath[];
  reports: Report[];
  report?: Report;
  path?: TrialPath;
  base?: TrialPath;
  trial?: number;
  against?: number;
  missing?: "report" | "trial" | "base";
}

export function resolveDesk(route: Workspace, paths: TrialPath[], reports: Report[]): Desk {
  // Older worker links also use the same structure, with the same comparison parent.
  if (route.tab === "model") route = modelPage(route);
  const report =
    route.report != null ? reports.find((r) => r.number === route.report) : reports.at(-1);
  const fromReport =
    route.tab === "report" ||
    (route.tab === "gallery" && !route.trial) ||
    (route.report != null && !route.trial);
  const trial =
    fromReport && report ? (report.trial ?? undefined) : (route.trial ?? paths.at(-1)?.trial);
  const path = paths.find((p) => p.trial === trial);
  const parent = path?.card.base ?? undefined;
  const requested =
    (fromReport && report ? report.against : (route.against ?? parent)) || undefined;
  // A gallery link may carry any pair (or a single photo). The structure,
  // training and rationale of a trial always belong to the recorded branch.
  const experiment = route.tab === "experiment";
  const outputs = !route.area || route.area === "output" || route.area === "evidence";
  const compare = experiment && outputs && (route.compare || requested !== parent);
  const against = experiment && !compare ? parent : requested;
  if (experiment && path && compare) {
    // An old comparison included the right trial's checkpoints. Its track
    // numbers can change when we restrict the series to the two final images.
    if (against && !route.compare)
      route = { ...route, points: undefined, track: route.track === 0 ? 0 : undefined };
    route = { ...route, trial, against: against ?? 0, compare: true };
  } else if (experiment && path && route.against != null && requested !== parent)
    // Old links could display one pair in the heading and another in the model.
    // Keep the photograph, but the previous pair's sample and point indices no longer apply.
    route = { ...withSeed(route, route.seed), trial, against: parent ?? 0, compare: undefined };
  const base = paths.find((p) => p.trial === against);
  const missing =
    route.report && !report
      ? "report"
      : trial && !path
        ? "trial"
        : against && (!base || against === trial)
          ? "base"
          : undefined;
  return { route, paths, reports, report, path, base, trial, against, missing };
}

export function page(
  experimentId: string,
  tab: Workspace["tab"],
  selected: Partial<Workspace> = {},
): Workspace {
  return { screen: "experiment", experimentId, tab, ...selected };
}
/** A structure belongs to the trial, regardless of an output filter or pair selection. */
function modelPage(from: Workspace) {
  const { trial, report, seed } = from;
  return page(from.experimentId, "experiment", { trial, report, seed, area: "structure" });
}

export function atReport(experimentId: string, tab: "gallery" | "report", report?: number) {
  return page(experimentId, tab, { report });
}
export function galleryReport(d: Desk) {
  if (
    d.route.tab !== "gallery" ||
    !d.route.trial ||
    (d.route.report &&
      d.trial === d.report?.trial &&
      d.against === (d.report?.against ?? undefined))
  )
    return d.report;
}

/** A link back to the last report with scores, never an automatic fallback. */
export function previousMeasuredReport(d: Desk) {
  const current = galleryReport(d);
  if (!current) return;
  const scored = new Set(d.paths.filter((p) => p.card.scored > 0).map((p) => p.trial));
  return [...d.reports]
    .reverse()
    .find(
      (r) =>
        r.number < current.number &&
        r.trial != null &&
        scored.has(r.trial) &&
        (r.against == null || scored.has(r.against)),
    );
}

export function pairOf(d: Desk) {
  return {
    trial: d.trial,
    against: d.against ?? 0,
    seed: d.route.seed,
    report: d.route.report,
  };
}
/** A different run may have different checkpoints and detections. */
export function withSeed(route: Workspace, seed?: number): Workspace {
  return {
    ...route,
    seed,
    track: undefined,
    step: undefined,
    candidate: undefined,
    group: undefined,
    points: undefined,
    category: undefined,
    offset: undefined,
    crop: undefined,
  };
}

export function galleryPage(d: Desk, category: GalleryFilter = "all", offset = 0) {
  if (d.route.tab === "report" || (d.route.tab === "gallery" && !d.route.trial && d.report))
    return page(d.route.experimentId, "gallery", {
      report: d.report?.number,
      tiles: d.route.tiles,
      order: d.route.order,
      category,
      offset,
      seed: d.route.seed,
    });
  return page(d.route.experimentId, "gallery", {
    ...pairOf(d),
    compare: d.route.compare,
    tiles: d.route.tiles,
    order: d.route.order,
    category,
    offset,
  });
}
/** Follow one branch without carrying over a different run's points or detections. */
export function followTrial(d: Desk, trial: number) {
  const { route } = d;
  return page(route.experimentId, "experiment", {
    trial,
    depth: route.depth,
    area:
      route.compare || route.area === "evidence" || route.area === "reason" ? "output" : route.area,
    image: route.image,
    report: route.report,
    seed: trial === d.trial ? route.seed : undefined,
  });
}

export function compareTrials(d: Desk) {
  const pair = startingPair(d.paths, d.trial);
  const other = d.against ?? pair?.b ?? d.paths.find((p) => p.trial !== d.trial)?.trial;
  return page(d.route.experimentId, "experiment", {
    trial: d.trial,
    against: other,
    compare: true,
    image: d.route.image,
    seed: d.route.seed,
    report: d.route.report,
    area: "output",
  });
}

/** Pick a side independently. Choosing the opposite trial swaps the sides. */
export function changeSide(d: Desk, side: "left" | "right", n: number) {
  const { route, against, trial } = d;
  const swap = n !== 0 && n === (side === "left" ? trial : against);
  return page(route.experimentId, route.tab, {
    trial: swap ? against : side === "right" ? n : trial,
    against: swap ? trial : side === "left" ? n : (against ?? 0),
    compare:
      route.tab === "gallery" ? (side === "left" ? !!n : !!against) || undefined : route.compare,
    area: route.area,
    depth: route.depth,
    tiles: route.tiles,
    image: route.image,
    seed: route.seed,
  });
}

export function experimentPage(d: Desk, area: Section = "output", image?: string) {
  return page(d.route.experimentId, "experiment", {
    ...pairOf(d),
    compare:
      ((area === "output" || area === "evidence") &&
        (d.route.compare || d.against !== (d.path?.card.base ?? undefined))) ||
      undefined,
    area,
    image,
    report:
      d.route.tab === "report" || (d.route.tab === "gallery" && !d.route.trial)
        ? d.report?.number
        : d.route.report,
    order: d.route.order,
    category: d.route.category,
    offset: d.route.offset,
  });
}
/** The row points to the evidence for this comparison. A comparison's
 * reference distribution belongs to this pair, not to the reference's parent. */
export function inspectRow(d: Desk, row: TrialPath) {
  const selected = { trial: row.trial, report: d.report?.number };
  if (row.card.scored && row.trial === d.trial) return experimentPage(d);
  if (row.trial === d.against && d.path?.measured && isBoxes(row) && row.measured)
    return experimentPage(d, "evidence");
  const parent = d.paths.find((p) => p.trial === row.card.base);
  const area =
    row.model && parent?.model && row.model !== parent.model
      ? "structure"
      : row.measured?.steps
        ? "learning"
        : undefined;
  return area
    ? page(d.route.experimentId, "experiment", { ...selected, area })
    : page(d.route.experimentId, "results", selected);
}

/** A trial or its evidence is part of Experiment. An independent object
 * (for example a paper) has no stage of its own. */
export function stageOf(route: Route, trial?: number): Page | undefined {
  if (route.screen === "experiment") {
    if (route.tab === "experiment" && route.area === "structure") return "model";
    const tab = route.tab ?? "purpose";
    return PAGES.find((p) => p === tab) ?? "experiment";
  }
  if (route.screen === "trial") return "experiment";
  if (route.screen === "objects") {
    if (isPlanObject(route)) return "purpose";
    if (route.type === "figure" && route.where.name === "trial_structure") return "model";
    if (trial || route.type === "figure" || route.type.startsWith("trial")) return "experiment";
  }
}

// Plans and milestones do not choose a comparison. Carry a report by its
// number, or a manual pair as selected (no base and an unknown base differ).
function throughPlan(route: Workspace, tab: Page, latest?: number) {
  const fromReport = route.tab === "report" || (route.tab === "gallery" && !route.trial);
  const report = route.report ?? (fromReport ? latest : undefined);
  if (tab === "report") return atReport(route.experimentId, tab, report);
  return page(route.experimentId, tab, {
    trial: fromReport ? undefined : route.trial,
    report,
    against: route.against,
    compare: route.compare,
    seed: route.seed,
    area: tab === "experiment" && !route.compare && report ? "overview" : undefined,
  });
}

/** Outside the main screens, use the trial being inspected, including
 * when an agent opened it directly. Never infer a report number from a trial. */
export function detailPage(
  experimentId: string,
  tab: Page,
  focus: { trial?: number; image?: string },
  overviewHash?: string,
  planSource?: Workspace,
): Workspace {
  if (tab === "model")
    return modelPage(detailPage(experimentId, "experiment", focus, overviewHash, planSource));
  if (planSource?.experimentId === experimentId) return throughPlan(planSource, tab);
  if (tab === "purpose") return page(experimentId, tab);
  const overview = overviewHash ? parseRoute(overviewHash) : undefined;
  const model =
    overview?.screen === "experiment" &&
    overview.experimentId === experimentId &&
    overview.trial === focus.trial
      ? overview
      : undefined;
  if (tab === "report") return atReport(experimentId, tab, model?.report);
  return page(experimentId, tab, {
    trial: focus.trial,
    image: tab === "experiment" && focus.trial ? (focus.image ?? model?.image) : undefined,
    report: model?.report,
    seed: model?.seed,
    against: model?.against,
  });
}

export function openTab(d: Desk, tab: Page): Workspace {
  const { route, report } = d;
  if (tab === "model") {
    if (stageOf(route) === "model") return route;
    return modelPage(openTab(d, "experiment"));
  }
  if (tab === route.tab && tab !== "experiment") return route;
  if (tab === "purpose" || tab === "history" || route.tab === "purpose" || route.tab === "history")
    return throughPlan(route, tab, report?.number);
  if (tab === "experiment" && route.tab === "experiment")
    return page(route.experimentId, tab, {
      trial: d.trial,
      report: route.report,
      seed: route.seed,
    });
  if (tab === "report")
    return atReport(
      route.experimentId,
      tab,
      route.report ?? (route.tab === "gallery" && !route.trial ? report?.number : undefined),
    );
  if (tab === "gallery") {
    // An image opened from a manually filtered gallery keeps its comparison.
    if (
      route.tab !== "report" &&
      !route.report &&
      !route.category &&
      !route.compare &&
      !route.trial
    )
      return atReport(route.experimentId, tab);
    return galleryPage(d, route.category, route.offset);
  }
  if (tab === "experiment" && d.trial)
    return experimentPage(d, route.image || route.compare ? "output" : "overview", route.image);
  if (tab === "experiment" && route.tab === "report" && report)
    return page(route.experimentId, tab, { report: report.number });
  return page(route.experimentId, tab);
}

export type GalleryRow = {
  sha: string;
  name: string;
  before: number | null;
  after: number;
  category: GalleryFilter | null;
  result?: ImageResult;
};
export type Sample = {
  sha: string;
  candidate: string;
  size: [number, number];
  box: number[];
  score: number;
  before?: number;
  mark?: "hit" | "wrong";
};
export type Bin = {
  hit: number;
  wrong: number;
  examples: Sample[];
};
export type Frame = {
  kind: "before" | "step" | "after";
  step: number | null;
  result: ImageResult & { true_score?: number };
};
export type Track = {
  truth?: number;
  candidate: string;
  box: number[];
  label: number;
  scores: (number | null)[];
};
export type Gallery = {
  trial: number;
  against: number | null;
  task: string;
  threshold: number | null;
  seeds: number[];
  choices: number[];
  missing?: string;
  unavailable?: number;
  states?: (string | null)[];
  count: number;
  total: number;
  page_size: number;
  counts: Partial<Record<GalleryFilter, number>>;
  coverage?: Record<"expected" | "other", { images: number; before: number; after: number }> | null;
  expected: Record<string, string>;
  groups?: Record<"added" | "removed" | "remain", Sample[]> | null;
  images: GalleryRow[];
  bins: Bin[];
  frames: Frame[];
  tracks: Track[];
};

/** One photo can contain several errors. Identity is the image and the
 * matched detection, never its rank in another trial. */
export function groupPage(
  d: Desk,
  groups: NonNullable<Gallery["groups"]>,
  key: keyof NonNullable<Gallery["groups"]>,
) {
  const { route } = d;
  if (route.group === key && route.tab === "experiment")
    return { ...route, group: undefined, candidate: undefined, track: 0, crop: undefined };
  const samples = groups[key];
  const sample = samples.find((s) => s.sha === route.image) ?? samples[0];
  if (!sample) return route;
  return {
    ...experimentPage(d, "output", sample.sha),
    group: key,
    candidate: sample.candidate,
    crop: true,
    category: undefined,
    offset: undefined,
  };
}

export function sampleList(rows: GalleryRow[], samples?: Sample[]) {
  if (!samples)
    return rows.map(({ sha, name }) => ({ sha, name, candidate: undefined as string | undefined }));
  const bySha = new Map(rows.map((r) => [r.sha, r.name]));
  return samples.map(({ sha, candidate }) => ({
    sha,
    name: bySha.get(sha) ?? sha.slice(0, 10),
    candidate,
  }));
}

export function galleryWhere(d: Desk, more: Shown["where"] = {}): Shown["where"] {
  return {
    ...(d.trial ? { trial: d.trial } : {}),
    ...(d.against ? { against: d.against } : {}),
    ...(d.route.seed != null ? { seed: d.route.seed } : {}),
    ...(more.image && d.route.compare && d.against ? { view: "final" } : {}),
    ...more,
  };
}
export function useGallery(d: Desk, extra: Shown["where"] | null = {}) {
  const query = new URLSearchParams(whereQuery(galleryWhere(d, extra ?? {})));
  // Finished trials cannot gain a seed. Keep visited outputs while the person
  // compares them. Decisions still explicitly invalidate the experiment.
  const complete = (p?: TrialPath) => p && p.card.scored > 0 && p.card.scored === p.card.runs;
  const stable = complete(d.path) && (!d.against || complete(d.base));
  const read = useApi<ObjectSet<Gallery>>(
    d.trial && !d.missing && extra
      ? "/v1/experiments/" + d.route.experimentId + "/objects/gallery?" + query
      : null,
    stable ? "saved" : 0,
  );
  return {
    data: read.previous ? null : read.data?.items[0],
    error: read.error,
    reload: read.reload,
  };
}
export function countOf(data: Gallery, filter: GalleryFilter) {
  if (filter === "all") return data.total;
  if (filter === "equal") return data.total - (data.counts.fewer ?? 0) - (data.counts.more ?? 0);
  return data.counts[filter] ?? 0;
}
export function selectedPoints(size: number, chosen?: number[]) {
  if (size < 2) return size ? [0] : []; // No plot to toggle for a single output.
  if (chosen) return [...new Set(chosen.filter((p) => p >= 0 && p < size))].sort((a, b) => a - b);
  return [0, size - 1];
}
export function togglePoint(points: number[], n: number) {
  return points.includes(n) ? points.filter((p) => p !== n) : [...points, n].sort((a, b) => a - b);
}
export function defaultImage(rows: GalleryRow[]) {
  // Start with the largest recorded change in error count, in source order on ties.
  const delta = (r: GalleryRow) => Math.abs(r.after - (r.before ?? 0));
  return rows.reduce<GalleryRow | undefined>(
    (best, r) => (!best || delta(r) > delta(best) ? r : best),
    undefined,
  );
}
export function defaultTrack(tracks: Track[], threshold: number | null, result?: ImageResult) {
  const boxes = result?.boxes;
  const remaining = tracks.findIndex((track) =>
    track.truth
      ? boxes?.[track.truth - 1]?.mark === "missed"
      : boxes?.some((b) => b.mark === "wrong" && b.candidate === track.candidate),
  );
  if (remaining >= 0) return remaining + 1;
  if (result?.errors) return 0;
  if (threshold == null) return 0;
  let best = 0,
    range = 0;
  for (const [i, t] of tracks.entries()) {
    if (t.truth) continue;
    const a = t.scores[0],
      b = t.scores.at(-1);
    if (a == null || b == null || a >= threshold === b >= threshold) continue;
    if (Math.abs(a - b) > range) {
      range = Math.abs(a - b);
      best = i + 1;
    }
  }
  return best;
}
export function isBoxes(p: TrialPath) {
  return p.task === "detection" || p.task === "segmentation";
}
