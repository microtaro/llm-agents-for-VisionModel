// A show is the server-checked selection (object_types.check_show). The worker
// chooses the object, the right side chooses how to draw that type.
import type { AgentEvent, Shown } from "@/api/types";
import { timelinePoints, whereQuery, type Route } from "./address";

type Subject = Pick<Shown, "type" | "where"> & { id?: string | null };

/** The object is independent of its caption, query order and wire types.
 * Server defaults may be omitted by a view. An empty points selection is
 * different from leaving points unspecified. */
function subjectKey(ref: Subject) {
  let id = ref.id ?? null;
  const query = new URLSearchParams(whereQuery(ref.where));
  if (ref.type === "report") {
    if (!query.has("number") && id) query.set("number", id);
    if (id === query.get("number")) id = null;
  }
  if (ref.type === "paper" && id && (!query.has("paper_id") || id === query.get("paper_id"))) {
    query.set("paper_id", id);
    id = null;
  }
  if (ref.type === "gallery") {
    if (query.has("points"))
      query.set("points", timelinePoints(query.get("points") ?? "").join(","));
    if (id === query.get("trial")) id = null;
    if (query.get("category") === "all") query.delete("category");
    if (query.get("offset") === "0") query.delete("offset");
    if (query.get("view") === "index") query.delete("view");
    if (!query.has("image") && query.get("view") === "grid") query.delete("view");
    if (query.get("view") === "evidence" && !query.has("group") && !query.has("bucket"))
      query.set("bucket", "0");
  }
  query.sort();
  return JSON.stringify([ref.type, id, query.toString()]);
}

export function sameObject(a?: Subject, b?: Subject): boolean {
  if (!a || !b) return a === b;
  return a.type === b.type && subjectKey(a) === subjectKey(b);
}

/** The subject sent with a question can be a whole trial. Its summary does
 * not show the seed-by-seed measurements linked by a trial_path answer. */
export function evidenceVisible(route: Route, current: Subject | undefined, shown: Subject) {
  if (shown.type === "trial_path" && route.screen === "experiment" && route.tab !== "results")
    return false;
  return sameObject(current, shown) || (route.screen === "objects" && sameObject(route, shown));
}

type Line = Pick<AgentEvent, "kind" | "data">;

export function shownOf(line: Line): Shown | undefined {
  const show = line.data?.show;
  return show && typeof show === "object" ? (show as Shown) : undefined;
}

/** A fresh answer controls an idle right side. Once a person opens or changes
 * a detail, only a deliberate action can take them away. A tool read on its
 * own is never a presentation. */
export function nextShow(
  lines: Line[],
  route: Route,
  asked: boolean,
  following: boolean,
): Shown | undefined {
  if (
    !asked &&
    !following &&
    !(route.screen === "experiment" && (!route.tab || route.tab === "purpose"))
  )
    return;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].kind === "human") continue;
    const shown = shownOf(lines[i]);
    if (shown) return shown;
  }
}
