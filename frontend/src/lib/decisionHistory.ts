// An applied proposal is represented by its actual decision. Deferrals, declines,
// withdrawals and failures are never inferred from the results or from dates.
import type { Decision, Plan, Proposal } from "@/api/types";

export type ProposalIndex = Pick<
  Proposal,
  | "id"
  | "experiment_id"
  | "agent"
  | "chat_id"
  | "tool"
  | "title"
  | "state"
  | "created_at"
  | "decided_at"
  | "decided_by"
> & { decline_reason?: string | null };
export interface HistoryRow {
  at: string;
  decision?: Decision;
  plan?: number;
  trial?: number;
  box?: ProposalIndex;
}
export function decisionHistory(decisions: Decision[], plans: Plan[], boxes: ProposalIndex[]) {
  const writes = new Map(plans.filter((p) => p.decision_id).map((p) => [p.decision_id, p.id]));
  const offered = new Map(boxes.map((p) => [p.id, p]));
  const claimed = new Set(decisions.map((d) => d.proposal_id));
  const rows = decisions.map((d): HistoryRow => {
    const plan = d.kind === "plan" ? writes.get(d.id) : d.content.plan_id;
    const trial = d.kind === "trial" ? d.content.number : d.content.trial;
    return {
      decision: d,
      at: d.decided_at,
      trial: typeof trial === "number" ? trial : undefined,
      plan: typeof plan === "number" ? plan : undefined,
      box: d.proposal_id ? offered.get(d.proposal_id) : undefined,
    };
  });
  for (const box of boxes) {
    if (claimed.has(box.id) || !["declined", "withdrawn", "failed"].includes(box.state)) continue;
    rows.push({ at: box.decided_at ?? box.created_at, box });
  }
  return rows.sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
}
