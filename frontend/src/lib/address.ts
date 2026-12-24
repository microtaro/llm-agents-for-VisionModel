// The address of a view is independent of who opened it. An object checked by
// the server has the same destination in a reply, report and shared URL.
import type { ObjectType, Shown } from "@/api/types";

/** These destinations appear beside the experiment name. The other
 * tab values still identify details in links and the worker's context. */
export const PAGES = ["purpose", "model", "experiment", "report", "history", "gallery"] as const;
export type Page = (typeof PAGES)[number];
export const TABS = [...PAGES, "data", "results"] as const;
export type Tab = (typeof TABS)[number];

export const SECTIONS = [
  "overview",
  "output",
  "evidence",
  "structure",
  "input",
  "learning",
  "reason",
] as const;
export const FILTERS = ["all", "fewer", "more", "equal", "changed", "same", "confidence"] as const;
export type Section = (typeof SECTIONS)[number];

export const TILE_SIZES = ["small", "medium", "large"] as const;
export type TileSize = (typeof TILE_SIZES)[number];

const DEPTHS = ["brief", "explain", "detail"] as const;
export type Depth = (typeof DEPTHS)[number];

/** An explicit evidence link lands on the requested item. The shorter
 * readings retain its address so Detail can restore it, including the seed. */
export function depthOf(route: Workspace): Depth {
  if (route.compare) return "detail";
  if (route.depth) return route.depth;
  return route.tab === "experiment" && (route.area ? route.area !== "overview" : !!route.image)
    ? "detail"
    : "brief";
}

/** Old image links and explicit comparisons still open the selected outputs. */
export function selectedSection(route: Workspace): Section {
  return route.area ?? (route.image || route.compare ? "output" : "overview");
}
export const FLOW_PARTS = ["input", "learning", "change", "sample", "model", "score"] as const;
export type FlowPart = (typeof FLOW_PARTS)[number];
export type GalleryFilter = (typeof FILTERS)[number];
export const TRAILS = ["report", "plan", "proposal"] as const;

export interface Workspace {
  screen: "experiment";
  experimentId: string;
  tab: Tab | null;
  depth?: Depth;
  tiles?: TileSize;
  trial?: number;
  report?: number;
  /** 0 is explicitly a single output. Absence uses the report or trial's base. */
  against?: number;
  /** Explicit comparison of outputs, independent of the trial's recorded parent. */
  compare?: boolean;
  seed?: number;
  area?: Section;
  part?: FlowPart;
  step?: number;
  image?: string;
  order?: "errors";
  category?: GalleryFilter;
  trail?: (typeof TRAILS)[number];
  offset?: number;
  track?: number;
  candidate?: string;
  points?: number[];
  crop?: boolean;
  zoom?: boolean;
  bucket?: number;
  group?: "removed" | "remain" | "added";
}

export type LibraryRoute = {
  screen: "library";
  papers?: Shown["where"];
  section?: "experiments" | "models" | "shelf" | "data" | "new";
  /** Model name or snapshot id selected in this section. */
  item?: string;
  label?: string;
  task?: string;
};

export type Route =
  | LibraryRoute
  | { screen: "settings" }
  | Workspace
  /** A trial note. Only a pasted link needs the fallback tab in "from". */
  | { screen: "trial"; experimentId: string; trial: number; from: Tab | null }
  /** A set of one type a worker showed. */
  | {
      screen: "objects";
      experimentId: string;
      type: ObjectType;
      where: Shown["where"];
      id: string | null;
      title: string;
    };

function tabOf(value: string | null): Tab | null {
  return TABS.find((tab) => tab === value) ?? null;
}

export function parseRoute(hash: string): Route {
  const [path, query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const section = parts[0];
  if (section === "experiments") return { screen: "library", section };
  if (section === "data" && !params.get("item")) return { screen: "library" };
  if (section === "models" || section === "shelf" || section === "data" || section === "new") {
    return {
      screen: "library",
      section,
      item: params.get("item") || undefined,
      label: section === "data" ? params.get("label") || undefined : undefined,
      task: section === "shelf" ? params.get("task") || undefined : undefined,
    };
  }
  if (parts[0] === "papers") return { screen: "library", papers: Object.fromEntries(params) };
  if (parts[0] === "settings") return { screen: "settings" };
  if (parts[0] === "e" && parts[1]) {
    if (parts[2] === "t" && /^\d+$/.test(parts[3] ?? "")) {
      return {
        screen: "trial",
        experimentId: parts[1],
        trial: Number(parts[3]),
        from: tabOf(params.get("from")),
      };
    }
    if (parts[2] === "o" && parts[3]) {
      // The set's conditions are the query, as the server reads them (ids a comma list).
      const where: Shown["where"] = {};
      for (const [key, value] of params) if (!["id", "title"].includes(key)) where[key] = value;
      return routeForShown(parts[1], {
        type: parts[3] as ObjectType,
        where,
        id: params.get("id"),
        title: params.get("title") ?? "",
      });
    }
    return workspaceRoute(parts[1], params);
  }
  return { screen: "library" };
}

/** A checked show opens the same place from a reply, a report, a draft or
 * a shared link. Preserve every condition on the generic object screen. */
export function routeForShown(experimentId: string, shown: Omit<Shown, "count">): Route {
  const { type, id, where, title } = shown;
  const trial = pathTrial(shown);
  if (trial != null) return { screen: "experiment", experimentId, tab: "results", trial };
  if (type === "report") {
    const raw = String(where.number ?? id ?? "");
    const report = /^\d+$/.test(raw) ? Number(raw) : undefined;
    return { screen: "experiment", experimentId, tab: "report", report };
  }
  if (type === "gallery") {
    const params = new URLSearchParams(whereQuery(where));
    const detail = params.has("image") || params.get("view") === "evidence";
    if (detail) params.set("area", params.has("image") ? "output" : "evidence");
    params.set("tab", detail ? "experiment" : "gallery");
    if (params.has("image") && params.get("view") === "final") params.set("compare", "1");
    if (!params.has("against")) params.set("against", "0");
    return workspaceRoute(experimentId, params);
  }
  return { screen: "objects", experimentId, type, id, where, title };
}

/** The timeline is chronological. A present, empty query selects no points. */
export function timelinePoints(raw: string) {
  const points = raw
    .split(",")
    .filter((n) => /^\d+$/.test(n))
    .map(Number)
    .filter(Number.isSafeInteger);
  return Array.from(new Set(points)).sort((a, b) => a - b);
}

function workspaceRoute(experimentId: string, params: URLSearchParams): Workspace {
  const tab = tabOf(params.get("tab"));
  const route: Workspace = { screen: "experiment", experimentId, tab };
  const depth = DEPTHS.find((value) => value === params.get("depth"));
  if (depth && tab === "experiment") route.depth = depth;
  if (tab === "gallery") {
    const tiles = TILE_SIZES.find((value) => value === params.get("tiles"));
    if (tiles) route.tiles = tiles;
    else if (depth) route.tiles = TILE_SIZES[DEPTHS.indexOf(depth)];
  }
  const read = (
    key: "trial" | "against" | "report" | "seed" | "offset" | "track" | "bucket" | "step",
    min = 0,
  ) => {
    const raw = params.get(key);
    if (raw && /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) >= min)
      route[key] = Number(raw);
  };
  if (tab && tab !== "data") read("trial", 1);
  if (tab === "history") {
    const trail = TRAILS.find((key) => key === params.get("trail"));
    if (trail) route.trail = trail;
  }
  if (PAGES.some((p) => p === tab)) read("report", 1);
  if (tab === "experiment" || tab === "gallery" || tab === "purpose" || tab === "history") {
    if (tab !== "experiment" && params.get("compare") === "1") route.compare = true;
    read("against");
    read("seed");
  }
  if (tab === "experiment" || tab === "gallery") {
    read("offset");
    if (params.get("order") === "errors") route.order = "errors";
    const category = FILTERS.find((k) => k === params.get("category"));
    if (category) route.category = category;
  }
  if (tab === "experiment") {
    const area = SECTIONS.find((k) => k === params.get("area"));
    if (area) route.area = area;
    const part = FLOW_PARTS.find((key) => key === params.get("part"));
    if (part && (!area || area === "overview") && params.get("compare") !== "1") {
      route.area = "overview";
      route.part = part;
      if (part === "learning") read("step");
    }
    if ((!area || area === "output" || area === "evidence") && params.get("compare") === "1")
      route.compare = true;
    const image = params.get("image");
    if (image && /^[a-f0-9]{64}$/.test(image)) route.image = image;
    if ((!area || area === "output") && params.get("zoom") === "1") route.zoom = true;
    read("track");
    read("bucket");
    if (route.bucket != null && route.bucket > 4) delete route.bucket;
    const group = params.get("group");
    if (group === "removed" || group === "remain" || group === "added") route.group = group;
    const candidate = params.get("candidate");
    if (candidate && /^[0-9a-f]{20}$/.test(candidate)) route.candidate = candidate;
    if (params.has("points")) route.points = timelinePoints(params.get("points") ?? "");
    if (params.has("crop")) route.crop = params.get("crop") === "1";
  }
  return route;
}

export function formatRoute(route: Route): string {
  if (route.screen === "library") {
    if (route.section) {
      const params = new URLSearchParams();
      if (route.item) params.set("item", route.item);
      if (route.section === "data" && route.label) params.set("label", route.label);
      if (route.section === "shelf" && route.task) params.set("task", route.task);
      return "#/" + route.section + (params.size ? "?" + params : "");
    }
    if (!route.papers) return "#/";
    const query = new URLSearchParams(whereQuery(route.papers)).toString();
    return "#/papers" + (query ? "?" + query : "");
  }
  if (route.screen === "settings") return "#/settings";
  const base = `#/e/${encodeURIComponent(route.experimentId)}`;
  if (route.screen === "trial")
    return `${base}/t/${route.trial}${route.from ? `?from=${route.from}` : ""}`;
  if (route.screen === "objects") {
    const query = new URLSearchParams(whereQuery(route.where));
    if (route.id) query.set("id", route.id);
    if (route.title) query.set("title", route.title);
    const text = query.toString();
    return `${base}/o/${route.type}${text ? `?${text}` : ""}`;
  }
  if (!route.tab) return base;
  const query = new URLSearchParams({ tab: route.tab });
  if (route.tab === "experiment" && route.depth) query.set("depth", route.depth);
  if (route.tab === "gallery" && route.tiles) query.set("tiles", route.tiles);
  if (route.tab === "history" && route.trail) query.set("trail", route.trail);
  if (route.tab !== "data" && route.trial) query.set("trial", String(route.trial));
  for (const key of [
    "report",
    "against",
    "seed",
    "area",
    "part",
    "step",
    "image",
    "category",
    "order",
    "offset",
    "track",
    "candidate",
    "bucket",
    "group",
  ] as const) {
    if (route[key] != null) query.set(key, String(route[key]));
  }
  if (route.compare) query.set("compare", "1");
  if (route.zoom) query.set("zoom", "1");
  if (route.points) query.set("points", route.points.join(","));
  if (route.crop != null) query.set("crop", route.crop ? "1" : "0");
  return base + "?" + query;
}

/** A line pointing at one trial's path opens the same results and marks that
 * path as shown. Other conditions must be preserved on the object screen. */
export function pathTrial(shown: Omit<Shown, "count">): number | undefined {
  if (shown.type !== "trial_path" || shown.id || Object.keys(shown.where).length !== 1) return;
  const trial = Number(shown.where.trial);
  if (Number.isSafeInteger(trial) && trial > 0) return trial;
}

/** A set's conditions as the server's query (ids as a comma list). */
export function whereQuery(where: Shown["where"]): Record<string, string> {
  return Object.fromEntries(
    Object.entries(where).map(([key, value]) => [
      key,
      Array.isArray(value) ? value.join(",") : String(value),
    ]),
  );
}
