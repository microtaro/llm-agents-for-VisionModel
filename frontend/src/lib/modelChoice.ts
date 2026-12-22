import type { PlanState } from "@/api/types";

/** The most candidates a plan names (the server's plans.Policy). */
export const MAX_CANDIDATES = 6;

// A task's whole models first (they need no head learnt from nothing), then the backbones.
const ROLE_ORDER = ["classifier", "detector", "segmenter", "backbone"];


export const FOLDED = ["backbone"];

/** The models in groups by how the task uses them; in a group, those of one published measure
 * together (in the shelf's order of the measures), each measure's strongest first. A number is
 * compared only with the numbers of its own measure: a group can hold several (an encoder's
 * linear probe and zero-shot top-1; a reader's document parse, page tests and line accuracy). */
export function modelGroups<M extends { as?: string; score: number; score_of: string }>(
  models: M[],
): { as: string; models: M[] }[] {
  const roles = [...new Set(models.map((m) => m.as ?? ""))].sort(
    (a, b) => ROLE_ORDER.indexOf(a) - ROLE_ORDER.indexOf(b),
  );
  const measures = [...new Set(models.map((m) => m.score_of))];
  return roles.map((as) => ({
    as,
    models: models
      .filter((m) => (m.as ?? "") === as)
      .sort(
        (a, b) => measures.indexOf(a.score_of) - measures.indexOf(b.score_of) || b.score - a.score,
      ),
  }));
}

/** The candidates after a person marks or unmarks a model, up to MAX_CANDIDATES, kept in the
 * groups' order (the plan names them the strongest first). */
export function toggled(candidates: string[], name: string, order: string[]): string[] {
  const next = candidates.includes(name)
    ? candidates.filter((c) => c !== name)
    : candidates.length < MAX_CANDIDATES
      ? [...candidates, name]
      : candidates;
  return [...next].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}


export function modelsWay(candidates: string[]): "fixed" | "compare" | "none" {
  return candidates.length === 0 ? "none" : candidates.length === 1 ? "fixed" : "compare";
}

/** Only during drafting can a person accept the steward's suggestion unchanged.
 * Starting fixes the plan even though the steward remains the author (F141). */
export function canDecide(
  written: { candidates?: string[] } | null | undefined,
  status: PlanState["items"][number]["status"],
  candidates: string[],
  started: boolean,
): boolean {
  const same = JSON.stringify(written?.candidates ?? []) === JSON.stringify(candidates);
  return candidates.length > 0 && (!same || (!started && status === "agent"));
}

/** A licence's name, without where it is said (the whole is shown on pointing at it). */
export function licenseName(license: string): string {
  return license.split(" (")[0];
}
