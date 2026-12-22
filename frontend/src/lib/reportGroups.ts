import { t } from "@/i18n";
import type { Milestone } from "./experimentHistory";

export type ReportEvent = Extract<Milestone, { kind: "report" }>;
type Other = Exclude<Milestone, ReportEvent>;
export type Group = {
  kind: "group";
  key: string;
  reports: ReportEvent[];
  members: Milestone[];
};
type Mark = { title?: string; older?: string };
export type Headings = Record<string, Mark>;

// Neither the mutable answer nor a row's screen position identifies it.
// The time and plan also distinguish reports generated from manual decisions.
export function reference({ report: r }: ReportEvent) {
  return JSON.stringify([r.event, r.at, r.plan_id, r.trial, r.number]);
}

export function suggested({ report, path }: ReportEvent) {
  return (
    report.reading?.question ||
    report.title ||
    path?.card.aim ||
    report.message ||
    t("desk.noSubject")
  );
}

export function editHeading(draft: Headings, row: ReportEvent, patch: Mark): Headings {
  const key = reference(row);
  return { ...draft, [key]: { ...draft[key], ...patch } };
}

// Only an explicit link to the very next older report joins two sections.
// Decisions in between stay at their own time, with no causal link implied.
export function grouped(rows: Milestone[], headings: Headings) {
  const result: (Group | Other)[] = [];
  let group: Group | undefined;
  let between: Other[] = [];
  for (const row of rows) {
    if (row.kind !== "report") {
      between.push(row);
      continue;
    }
    if (group && headings[reference(group.reports.at(-1)!)]?.older === reference(row)) {
      group.reports.push(row);
      group.members.push(...between, row);
    } else {
      group = { kind: "group", key: row.key, reports: [row], members: [row] };
      result.push(...between, group);
    }
    between = [];
  }
  result.push(...between);
  return result;
}

function storageKey(experimentId: string) {
  return "modelloop.report-headings." + experimentId;
}

export function readHeadings(experimentId: string): Headings | null {
  if (typeof window === "undefined") return {};
  try {
    const entries = JSON.parse(window.localStorage.getItem(storageKey(experimentId)) ?? "{}");
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) return null;
    for (const mark of Object.values(entries) as Mark[]) {
      if (
        !mark ||
        typeof mark !== "object" ||
        (mark.title != null && typeof mark.title !== "string") ||
        (mark.older != null && typeof mark.older !== "string")
      )
        return null;
    }
    return entries;
  } catch {
    // Keep the factual history available; the view indicates the read failure.
    return null;
  }
}

export function saveHeadings(experimentId: string, draft: Headings) {
  const saved: Headings = {};
  for (const [key, { title, older }] of Object.entries(draft)) {
    const heading = title?.trim();
    if (heading || older) saved[key] = { title: heading || undefined, older };
  }
  const key = storageKey(experimentId);
  if (Object.keys(saved).length) window.localStorage.setItem(key, JSON.stringify(saved));
  else window.localStorage.removeItem(key);
  return saved;
}
