// The right pane has one browser history. A route describes what to display,
// the move that opened it determines which visit to restore.
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import {
  formatRoute,
  parseRoute,
  selectedSection,
  type Route,
  type Tab,
  type Workspace,
} from "./address";
export {
  FILTERS,
  PAGES,
  SECTIONS,
  TABS,
  formatRoute,
  parseRoute,
  pathTrial,
  routeForShown,
  whereQuery,
  type LibraryRoute,
  type GalleryFilter,
  type Page,
  type Route,
  type Section,
  type Tab,
  type Workspace,
} from "./address";

/** Keep the selected evidence addressable, including on return from a cited figure. */
export function showPath(experimentId: string, trial: number) {
  go({ screen: "experiment", experimentId, tab: "results", trial });
}


export function tabOfPlace(place: string): Tab | null {
  if (place === "trial") return "experiment";
  if (place === "plan") return "purpose";
  return null;
}

export function structureTrial(route: Route) {
  if (
    route.screen === "objects" &&
    route.type === "figure" &&
    route.where.name === "trial_structure"
  ) {
    const n = Number(route.where.trial);
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
}

/** The view changes in place when choosing a different value on the same
 * page. Opening a specific example from the distribution, a layer or the
 * full size viewer is a visit in its own right. */
export function isSelection(current: Route, next: Route): boolean {
  const papers = (r: Route) =>
    r.screen === "library"
      ? r.papers
      : r.screen === "objects" && r.type === "paper"
        ? { ...r.where, paper_id: r.id ?? r.where.paper_id }
        : undefined;
  const from = papers(current),
    to = papers(next);
  if (
    from &&
    to &&
    current.screen === next.screen &&
    (current.screen === "library" ||
      (current.screen === "objects" &&
        next.screen === "objects" &&
        current.experimentId === next.experimentId))
  )
    return from.paper_id === to.paper_id && Boolean(from.part) === Boolean(to.part);
  if (current.screen === "trial" && next.screen === "trial")
    return current.experimentId === next.experimentId && current.from === next.from;
  if (
    current.screen !== "experiment" ||
    next.screen !== "experiment" ||
    current.experimentId !== next.experimentId ||
    current.tab !== next.tab ||
    (current.tab === "experiment" && current.compare !== next.compare) ||
    current.zoom !== next.zoom
  )
    return false;
  // Under the trial, the rationale and the reference distribution are
  // reading details. A bucket or a trial inside either is just a selection.
  return (
    current.area === next.area ||
    ![current.area, next.area].some(
      (area) => area === "evidence" || area === "reason" || area === "structure",
    )
  );
}

/** Only shared links need a logical parent. A visit in the app uses its real origin. */
export function directParent(route: Route): Route {
  if (route.screen === "library" && route.item) {
    if (route.section === "new") return { screen: "library", section: "data", item: route.item };
    if (route.section === "data") return { screen: "library" };
    return { ...route, item: undefined };
  }
  if (route.screen === "library" && (route.papers?.part || route.papers?.paper_id))
    return { screen: "library", papers: {} };
  if (!("experimentId" in route)) return { screen: "library" };
  const { experimentId } = route;
  const work: Workspace = { screen: "experiment", experimentId, tab: "experiment" };
  if (route.screen === "trial")
    return { ...work, tab: route.from ?? "results", trial: route.trial };
  if (route.screen === "objects") {
    if (route.type === "paper" && route.where.part)
      return { ...route, id: null, where: {}, title: "" };
    const trial = structureTrial(route);
    return trial ? { ...work, trial, area: "structure" } : { ...work, tab: "purpose" };
  }
  if (route.zoom) return { ...route, zoom: undefined };
  if (
    route.tab === "experiment" &&
    (route.area === "reason" || route.area === "evidence") &&
    !route.report
  )
    return { ...route, area: "output" };
  if (route.tab === "experiment" && route.image && route.category) {
    const { trial, against, compare, report, seed, category, offset } = route;
    return {
      ...work,
      tab: "gallery",
      trial,
      against,
      compare,
      report,
      seed,
      category,
      offset,
      order: route.order,
    };
  }
  if ((route.tab === "gallery" || route.tab === "experiment") && route.report)
    return { ...work, tab: "report", report: route.report };
  if (route.tab === "experiment" && route.compare)
    return { ...work, trial: route.trial, image: route.image, seed: route.seed };
  if (route.tab === "experiment" && selectedSection(route) === "output")
    return { ...work, trial: route.trial, area: "overview" };
  if (
    route.tab === "results" ||
    route.tab === "history" ||
    route.tab === "data" ||
    route.tab === "model"
  )
    return {
      ...work,
      trial: route.trial,
      area: route.tab === "model" ? "structure" : route.tab === "data" ? "input" : undefined,
    };
  return { screen: "library" };
}

/** The same model can be on a trial page or be a figure shown by the worker. */
function modelLocation(route: Route) {
  if (route.screen === "objects") {
    const trial = structureTrial(route);
    if (trial)
      return { experimentId: route.experimentId, trial, path: String(route.where.module ?? "") };
  }
  if (
    route.screen === "experiment" &&
    route.trial &&
    (route.tab === "model" || (route.tab === "experiment" && route.area === "structure"))
  )
    return { experimentId: route.experimentId, trial: route.trial, path: "" };
}

type ModelLocation = NonNullable<ReturnType<typeof modelLocation>>;

/** Only consecutive visits inside this trial's model are breadcrumb targets.
 * The actual photo, timeline and scroll remain on the browser entries. */
export function modelAncestors(current: Route, next: Route, previous: string[] = []): string[] {
  const from = modelLocation(current);
  const to = modelLocation(next);
  if (!from || !to?.path || from.experimentId !== to.experimentId || from.trial !== to.trial)
    return [];
  return [...previous, from.path];
}

export function isPlanObject(route: Route) {
  return (
    route.screen === "objects" &&
    (route.type === "plan" || (route.type === "figure" && route.where.name === "plan_samples"))
  );
}

/** Keep the reading that led to a plan across its revisions and examples. */
export function planOrigin(from: Route, next: Route, previous?: Workspace) {
  if (next.screen !== "objects" || !isPlanObject(next)) return;
  const source = from.screen === "experiment" ? from : previous;
  if (source?.experimentId === next.experimentId) return source;
}

interface Entry {
  target: string;
  /** Relative to a direct link. A selection keeps the same position. */
  position?: number;
  origin?: string;
  /** A stage button and a link in a report can open the very same gallery. */
  fromContent?: boolean;
  planOrigin?: Workspace;
  bookmark?: string;
  following?: boolean;
  parents?: string[];
  /** The root of this figure, even if a different trial later replaces that history entry. */
  overview?: string;
  lastModule?: ModelLocation;
  zoomChild?: boolean;
  scroll?: ReturnType<typeof rightPosition>;
}

/** State belongs to exactly one browser entry. A pasted URL has no origin. */
export function currentEntry(): Entry | undefined {
  const saved = window.history.state as Entry | null;
  if (saved && saved.target === window.location.hash) return saved;
}

export function followingShow() {
  return currentEntry()?.following === true;
}

/** Scrolling or opening a disclosure inside a presentation is also a
 * deliberate inspection, even when the address has not changed. */
export function inspectRight() {
  const entry = currentEntry();
  if (entry?.following) window.history.replaceState({ ...entry, following: false }, "");
}

/** Remember what "latest" currently means without freezing the live page.
 * The URL is pinned only on leaving, using the same selection as the talk. */
export function bookmarkSelection(route: Route, trial?: number, report?: number) {
  if (
    route.screen !== "experiment" ||
    formatRoute(route) !== formatRoute(parseRoute(window.location.hash))
  )
    return;
  const bookmark = formatRoute({
    ...route,
    trial: trial ?? route.trial,
    report: report ?? route.report,
  });
  const target = window.location.hash;
  const entry = currentEntry();
  if (bookmark !== target || entry?.bookmark)
    window.history.replaceState({ ...entry, target, bookmark }, "");
}

function rightPosition(view: HTMLElement | null) {
  return {
    top: view?.scrollTop ?? 0,
    page: window.scrollY,
    inner: view
      ? Array.from(
          view.querySelectorAll<HTMLElement>("[data-restore]"),
          (e): [string, number, number] => [e.dataset.restore!, e.scrollLeft, e.scrollTop],
        )
      : [],
    open: view
      ? Array.from(view.querySelectorAll("details")).flatMap((el, i) => (el.open ? [i] : []))
      : [],
  };
}

type Move = "visit" | "stage" | "select" | "show" | "resolve";

/** A choice edits this entry. A visit (including the worker's show) saves
 * the exact place being read. Resolving a default is not a human choice. */
export function go(route: Route, move?: Move) {
  const current = parseRoute(window.location.hash);
  const target = formatRoute(route);
  const history = window.history;
  const entry = currentEntry();
  const origin = entry?.bookmark ?? formatRoute(current);
  const replace =
    !move || move === "stage"
      ? isSelection(current, route)
      : move === "select" || move === "resolve";
  if (target === formatRoute(current) || (!replace && target === origin)) return;
  if (replace && target === entry?.origin && visitOrigin()) {
    // Picking the report we just came from should not leave two identical
    // entries, with a Back button pointing at the current report.
    history.back();
    return;
  }
  if (replace) {
    history.replaceState(
      {
        ...entry,
        target,
        fromContent: move !== "stage" && entry?.fromContent,
        bookmark: undefined,
        scroll: move === "resolve" ? entry?.scroll : undefined,
        following: move === "resolve" && entry?.following,
      },
      "",
      target,
    );
  } else {
    const from = parseRoute(origin);
    const view = document.querySelector<HTMLElement>("[data-experiment-view]");
    const scroll = rightPosition(view);
    const zoom = route.screen === "experiment" && route.zoom;
    // On a narrow screen the page itself scrolls past the conversation.
    // Keep the header in place, not the previous document's reading offset.
    const page = Math.max(0, scroll.page + Math.min(0, view?.getBoundingClientRect().top ?? 0));
    const nextModel = modelLocation(route);
    const parents = modelAncestors(from, route, entry?.parents);
    history.replaceState(
      {
        ...entry,
        target: origin,
        position: entry?.position ?? 0,
        bookmark: undefined,
        following: false,
        zoomChild: zoom,
        lastModule: nextModel?.path ? nextModel : entry?.lastModule,
        scroll,
      },
      "",
      origin,
    );
    history.pushState(
      {
        target,
        origin,
        fromContent: move !== "stage",
        planOrigin: planOrigin(from, route, entry?.planOrigin),
        position: (entry?.position ?? 0) + 1,
        following: move === "show",
        scroll: zoom ? undefined : { top: 0, page, inner: [], open: [] },
        parents,
        overview: parents.length ? (parents.at(-1) === "" ? origin : entry?.overview) : undefined,
      },
      "",
      target,
    );
  }
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function openModule(experimentId: string, trial: number, path = "", adjacent = false) {
  const entry = currentEntry();
  const current = parseRoute(window.location.hash);
  const here = modelLocation(current);
  const same = here?.experimentId === experimentId && here.trial === trial;
  if (same && here.path === path) return;
  if (same && !adjacent) {
    const parents = entry?.parents ?? [];
    const at = parents.lastIndexOf(path);
    if (at !== -1 && parents.length - at < window.history.length) {
      window.history.go(at - parents.length);
      return;
    }
    if (!path) {
      // The original overview may have been replaced while this module
      // was in the Forward list. A pasted module uses its own trial.
      returnToParent(current, entry?.overview);
      return;
    }
  }
  go(
    {
      screen: "objects",
      experimentId,
      type: "figure",
      id: null,
      title: "",
      where: { name: "trial_structure", trial, ...(path ? { module: path } : {}) },
    },
    adjacent ? "select" : "visit",
  );
}

export function backTitle(route: Route, version: (id: string) => number | string = (id) => id) {
  switch (route.screen) {
    case "library":
      if ((route.section === "models" || route.section === "shelf") && route.item)
        return route.item;
      if (route.section) return t(`library.nav.${route.section}`);
      return t(route.papers ? "object.paper" : "library.nav.data");
    case "settings":
      return t("settings.title");
    case "trial":
      return t("note.here", { trial: route.trial });
    case "objects":
      if (route.type === "plan") {
        if (route.id) return t("versions.plan", { id: version(route.id) });
        if (route.where.all) return t("versions.history");
      }
      if (structureTrial(route)) return String(route.where.module ?? t("desk.allModel"));
      return route.title || t(`object.${route.type}`);
    case "experiment":
      if (route.tab === "report" && route.report)
        return t("desk.reportNo", { number: route.report });
      if (route.tab === "experiment") {
        if (route.compare && route.area !== "evidence") return t("desk.comparison");
        if (route.trial && selectedSection(route) === "output")
          return t("desk.currentTrial", { n: route.trial });
        if (route.trial && selectedSection(route) === "overview")
          return t("trial.number", { number: route.trial });
        const area = t(`desk.area.${selectedSection(route)}`);
        return route.trial && route.area !== "reason" && route.area !== "evidence"
          ? t("desk.backTrial", { n: route.trial, area })
          : area;
      }
      return t(`tab.${route.tab ?? "purpose"}`);
  }
}

export function visitOrigin(): Route | undefined {
  const origin = currentEntry()?.origin;
  if (typeof origin !== "string" || !origin.startsWith("#/") || window.history.length < 2) return;
  const from = parseRoute(origin);
  const current = parseRoute(window.location.hash);
  if (
    "experimentId" in current &&
    "experimentId" in from &&
    current.experimentId !== from.experimentId
  )
    return;
  return from;
}

export function backTarget(): Route {
  return visitOrigin() ?? directParent(parseRoute(window.location.hash));
}

/** The visible return link belongs to the opened detail. Browser navigation
 * and Escape still follow every visit, including switches between stages. */
export function detailBackTarget(): Route | undefined {
  const route = parseRoute(window.location.hash);
  const origin = visitOrigin();
  if (route.screen === "library") {
    if (
      route.section === "shelf" &&
      (origin?.screen === "experiment" ||
        (origin?.screen === "library" && origin.section === "new"))
    )
      return origin;
    if (!route.item && route.section !== "new" && !route.papers?.paper_id && !route.papers?.part)
      return;
  }
  if (route.screen === "experiment") {
    const fromContent = currentEntry()?.fromContent;
    if (fromContent === false) return;
    if (
      fromContent &&
      origin &&
      ("experimentId" in origin || (origin.screen === "library" && origin.item))
    )
      return origin;
    // Shared evidence has a parent in the experiment. History and Model are
    // also reachable by direct URL, but are stages in their own right.
    if (route.tab === "history" || route.tab === "model") return;
    const parent = directParent(route);
    return parent.screen === "library" ? undefined : (origin ?? parent);
  }
  return origin ?? directParent(route);
}

function returnToParent(current: Route, overview?: string) {
  const target = overview ?? formatRoute(directParent(current));
  if (target === formatRoute(current)) return false;
  const entry = currentEntry();
  const lastModule = modelLocation(current);
  const origin = visitOrigin();
  window.history.replaceState(
    {
      target,
      origin: origin && formatRoute(origin),
      position: entry?.position,
      lastModule,
    },
    "",
    target,
  );
  window.dispatchEvent(new HashChangeEvent("hashchange"));
  return true;
}

export function goBack() {
  if (!visitOrigin()) return returnToParent(parseRoute(window.location.hash));
  window.history.back();
  return true;
}

/** The two sizes edit the same image selection. When the browser closes the
 * viewer, retain those edits on its own entry, including after a reload. */
export function closeZoom(large: Route, target: Route): Workspace | undefined {
  if (
    large.screen === "experiment" &&
    large.zoom &&
    target.screen === "experiment" &&
    target.tab === "experiment" &&
    !target.zoom &&
    large.experimentId === target.experimentId &&
    large.compare === target.compare &&
    large.trial === target.trial &&
    large.against === target.against
  )
    return { ...large, zoom: undefined };
}

/** Browser Back and Forward supply the address being left. An in-app move
 * has already recorded its transition in go(). */
export function arrival(prior?: Route, previous?: Entry): Route {
  const target = parseRoute(window.location.hash);
  const entry = currentEntry();
  const edited = prior && entry?.zoomChild ? closeZoom(prior, target) : undefined;
  const departed = prior && modelLocation(prior);
  const here = modelLocation(target);
  const lastModule =
    departed?.path && here?.experimentId === departed.experimentId && here.trial === departed.trial
      ? departed
      : entry?.lastModule;
  // Back, select a different item, then Forward: the actual previous
  // address may have changed while this entry was in the forward list.
  const forward = prior && previous?.position != null && entry?.position === previous.position + 1;
  // Browser navigation is deliberate. A restored show must not start
  // following fresh answers while the person reads it.
  if (prior && (forward || edited || lastModule || entry?.following)) {
    const hash = edited ? formatRoute(edited) : window.location.hash;
    window.history.replaceState(
      {
        ...entry,
        target: hash,
        following: false,
        lastModule,
        origin: forward ? formatRoute(prior) : entry?.origin,
        parents: forward ? modelAncestors(prior, target, previous?.parents) : entry?.parents,
      },
      "",
      hash,
    );
  }
  return edited ?? target;
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    let hash = window.location.hash;
    let previous = currentEntry();
    const read = (traversed: boolean) => {
      const next = traversed
        ? arrival(parseRoute(hash), previous)
        : parseRoute(window.location.hash);
      hash = window.location.hash;
      previous = currentEntry();
      setRoute(next);
    };
    // Back and Forward also traverse two entries with the same hash.
    const pop = () => read(true);
    const changed = () => {
      if (hash !== window.location.hash) read(false);
    };
    window.addEventListener("popstate", pop);
    window.addEventListener("hashchange", changed);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("hashchange", changed);
    };
  }, []);
  return route;
}
