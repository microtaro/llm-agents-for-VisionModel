// A report is a point in time. Only its recorded subject is the focus, and
// only that trial's recorded base identifies the branch it was changed from.
import type { Decision, Plan, TrialPath } from "@/api/types";
import { t } from "@/i18n";
import { decisionHistory, type ProposalIndex } from "./decisionHistory";
import { planRows, type PlanRow } from "./planVersions";
import { planValueText } from "./talk";
import type { Desk, Report } from "./workspace";

export type Milestone = { at: string; key: string } & (
  | { kind: "report"; report: Report; path?: TrialPath; stopped: boolean; related: number[] }
  | {
      kind: "plan";
      action: "initial" | "draft" | "revision" | "start" | "resume";
      plan: Plan;
      changes: PlanRow[];
      box?: ProposalIndex;
    }
  | { kind: "proposal"; box: ProposalIndex }
);

// Keep an unchanged short representation (e.g. two new examples replacing
// two old ones) from looking like a numerical change. The plan has the detail.
export function changeText({ field, before, after }: PlanRow) {
  const a = before === undefined ? t("plan.status.open") : planValueText(field, before);
  const b = after === undefined ? t("plan.status.open") : planValueText(field, after);
  return a === b ? undefined : { a, b };
}

export function planHeadline(
  { action, plan, changes, box }: Extract<Milestone, { kind: "plan" }>,
  version: (id: number) => number | string = (id) => id,
) {
  if (action === "initial") return plan.content.goal;
  if (action === "start" || action === "resume")
    return box?.title || t("versions.plan", { id: version(plan.id) });
  return revisionText(plan, changes);
}

export function revisionText(plan: Plan, changes: PlanRow[]) {
  if (!changes.length) return t("versions.same");
  return changes
    .map((row) => {
      const name = t(`plan.item.${row.field}`);
      if (row.field === "goal") return [name, plan.content.goal].join(" · ");
      if (changes.length > 1 && row.field !== "budget") return name;
      const words = changeText(row);
      return words ? t("trailRead.change", { name, ...words }) : name;
    })
    .join(t("text.list"));
}

export function milestones(
  { reports, paths }: Pick<Desk, "reports" | "paths">,
  plans: Plan[],
  decisions: Decision[],
  boxes: ProposalIndex[],
) {
  const result: Milestone[] = [];
  const rows = decisionHistory(decisions, plans, boxes);
  const byDecision = new Map(rows.map((row) => [row.decision?.id, row]));
  const writes = new Set(plans.map((plan) => plan.decision_id));
  const stops = new Map<number, string>();
  for (const { decision, box, trial, plan, at } of rows) {
    if (!decision && box) result.push({ kind: "proposal", at, key: box.id, box });
    if (decision?.kind === "trial_stop" && trial != null) stops.set(trial, at);
    if (decision?.kind === "start" && !writes.has(decision.id)) {
      // Starting a fully specified plan or resuming needs no new version.
      const current = plans.find((p) => p.id === plan);
      if (current)
        result.push({
          kind: "plan",
          action: decision.content.with_trial === true ? "start" : "resume",
          plan: current,
          changes: [],
          at,
          key: decision.id,
          box,
        });
    }
  }

  // A plan write at start resolves open items. Show this separately from
  // decisions to revise the goal or the budget. IDs can skip other experiments.
  const ordered = [...plans].sort((a, b) => a.id - b.id);
  ordered.forEach((plan, index) => {
    const row = plan.decision_id ? byDecision.get(plan.decision_id) : undefined;
    const previous = ordered[index - 1];
    result.push({
      kind: "plan",
      at: plan.written_at,
      key: "plan-" + plan.id,
      action: !previous
        ? "initial"
        : row?.decision?.kind === "start"
          ? "start"
          : !plan.decision_id
            ? "draft"
            : "revision",
      plan,
      changes: planRows(plan, previous).filter((r) => r.changed),
      box: row?.box,
    });
  });

  const byTrial = new Map(paths.map((p) => [p.trial, p]));
  for (const report of reports) {
    const n = report.trial;
    const stop = n != null ? stops.get(n) : undefined;
    const path = n != null && report.available.includes(n) ? byTrial.get(n) : undefined;
    // A report can compare against a sibling and omit the base from its citations.
    const related = new Set([n, path?.card.base, report.against, ...report.trials]);
    result.push({
      kind: "report",
      at: report.at,
      key: "report-" + report.number,
      report,
      path,
      related: [...related].filter(
        (trial): trial is number => trial != null && report.available.includes(trial),
      ),
      stopped: !!stop && Date.parse(stop) <= Date.parse(report.at),
    });
  }
  return result.reverse().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
