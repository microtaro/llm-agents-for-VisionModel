import type { ShelfModel } from "@/api/types";
import { modelGroups } from "./modelChoice";
// The model shelf as the library shows it (definition 3, 4; the server's shelf.py): each model's
// state, how many there are in each, and which a person may take off.

/** A shelf model's state now: being checked, usable by plans, failed its check, taken off. */
export type ShelfState = "checking" | "usable" | "failed" | "retired";

/** The order the states are shown in: what plans can use first. */
export const SHELF_STATES: ShelfState[] = ["usable", "checking", "failed", "retired"];

/** How many models are in each state. */
export function shelfCounts(models: { state?: ShelfState }[]): Record<ShelfState, number> {
  const counts = { usable: 0, checking: 0, failed: 0, retired: 0 };
  for (const m of models) if (m.state) counts[m.state] += 1;
  return counts;
}

/** The models in the states' order, each state's in the order they were added. */
export function byState<M extends { state?: ShelfState }>(models: M[]): M[] {
  const at = (m: M) => SHELF_STATES.indexOf(m.state ?? "usable");
  return models
    .map((m, i) => ({ m, i }))
    .sort((a, b) => at(a.m) - at(b.m) || a.i - b.i)
    .map(({ m }) => m);
}

/** Whether a person may take the model off: a usable one, or one that failed its check (a
 * model being checked is waited for; one taken off is off). */
export function canRetire(m: { state?: ShelfState }): boolean {
  return m.state === "usable" || m.state === "failed";
}

/** Publish numbers in separate groups. Ordering is meaningful only within a benchmark.
 * A task chooses the role. A global name search has no single role. */
export function catalogGroups(models: ShelfModel[], task?: string) {
  const eligible = byState(models).filter((m) => !task || m.uses[task]);
  return modelGroups(eligible.map((m) => ({ ...m, as: task ? m.uses[task] : undefined }))).map(
    (group) => ({
      as: group.as,
      count: group.models.length,
      measures: [...new Set(group.models.map((m) => m.score_of))].map((key) => ({
        key,
        models: byState(group.models.filter((m) => m.score_of === key)),
      })),
    }),
  );
}
