import { createContext, useContext } from "react";
import type { Plan, Proposal } from "@/api/types";
import { PLAN_ITEMS } from "./talk";

const fields = [...PLAN_ITEMS, "samples", "leave_out"] as const;
type Field = (typeof fields)[number];
export type PlanRow = { field: Field; before?: unknown; after?: unknown; changed: boolean };

// Ignore object-key order. A missing item and an explicit "none" are distinct.
function normalized(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalized);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([key, v]) => [key, normalized(v)]),
  );
}

export function planRows(plan: Plan, previous?: Plan): PlanRow[] {
  return fields.map((field) => {
    const before = previous?.content[field],
      after = plan.content[field];
    const changed =
      !!previous && JSON.stringify(normalized(before)) !== JSON.stringify(normalized(after));
    return { field, before, after, changed };
  });
}

export function proposedPlanRows(box: Proposal): PlanRow[] {
  const values = box.preview?.changes;
  if (box.tool !== "plan_set" || !values || typeof values !== "object") return [];
  return fields.flatMap((field) => {
    const pair = (values as Record<string, unknown>)[field];
    return Array.isArray(pair) && pair.length === 2
      ? [{ field, before: pair[0], after: pair[1], changed: true }]
      : [];
  });
}

/** IDs are shared by experiments, so the previous plan is never just id-1. */
export function priorPlan(plans: Plan[], id: number) {
  return plans.filter((p) => p.id < id).sort((a, b) => b.id - a.id)[0];
}

// A slot is one run. Never put hours on the same scale, or draw an unbounded
// number of elements when a plan specifies a large run budget.
export function runScale(row: PlanRow) {
  if (row.field !== "budget") return null;
  const runs = (v: unknown) => (v as Plan["content"]["budget"])?.runs;
  const a = runs(row.before),
    b = runs(row.after);
  if (a == null || b == null || a === b || !(a > 0 && b > 0)) return null;
  const total = Math.max(a, b);
  return { a, b, total, slots: total <= 12 };
}

/** The database id stays in addresses. Only writes of this experiment count toward a revision. */
export function numberPlans(plans: Plan[]) {
  const numbers = new Map([...plans].sort((a, b) => a.id - b.id).map((p, i) => [p.id, i + 1]));
  return (id: number | string) => numbers.get(Number(id)) ?? "…";
}
export const PlanHistory = createContext<{
  plans: Plan[];
  version: (id: number | string) => number | string;
}>({ plans: [], version: (id) => id });
export function usePlanHistory() {
  return useContext(PlanHistory);
}
