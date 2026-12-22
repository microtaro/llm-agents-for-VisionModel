// One image's objects as the evaluator judged them (the server's figure "image": detection.judged),
// narrowed to a score a person chooses (definition 10). The server matched every object given;
// an object's match depends only on those scored above it, so the objects from any score on are
// the server's, narrowed: nothing is matched again here.
import type { GridBox } from "@/components/charts";

/** How the evaluator judged an object given: a hit, or its kind of error (as TIDE sorts them). */
export type Judged =
  | "hit"
  | "duplicate"
  | "classification"
  | "localization"
  | "both"
  | "background";

/** The kinds of error in the order they are said (the error kinds figure's order). */
export const WRONG_KINDS = [
  "classification",
  "localization",
  "both",
  "duplicate",
  "background",
] as const satisfies readonly Judged[];

export interface TrueObject extends GridBox {
  /** The score from which an object given finds it; null when none does. */
  found_at: number | null;
  /** Its overlap (IoU) with the object that finds it. */
  overlap: number | null;
}

export interface GivenObject extends GridBox {
  score: number;
  judged: Judged;
  /** The overlap (IoU) it is judged by: with the true object it found, or the nearest one. */
  overlap: number | null;
}

export interface ImageFigure {
  sha: string;
  size: [number, number];
  trial: number;
  iou: number;
  count_score: number;
  truths: TrueObject[];
  /** Every object given, the most sure first. */
  given: GivenObject[];
}

/** What a box is in the picture: a true object found or missed, an object given right or not. */
export type Mark = "found" | "missed" | "hit" | "wrong";

export interface AtScore {
  truths: { object: TrueObject; mark: "found" | "missed" }[];
  given: { object: GivenObject; mark: "hit" | "wrong" }[];
  found: number;
  missed: number;
  hit: number;
  wrong: number;
  /** The objects given that are wrong, by kind. */
  byKind: Record<(typeof WRONG_KINDS)[number], number>;
}

/** The image's objects from a score on: a true object is found when the object that finds it is
 * counted; the objects given under the score are not counted. */
export function atScore(figure: Pick<ImageFigure, "truths" | "given">, score: number): AtScore {
  const truths = figure.truths.map((object) => ({
    object,
    mark:
      object.found_at !== null && object.found_at >= score
        ? ("found" as const)
        : ("missed" as const),
  }));
  const given = figure.given
    .filter((object) => object.score >= score)
    .map((object) => ({
      object,
      mark: object.judged === "hit" ? ("hit" as const) : ("wrong" as const),
    }));
  const byKind = Object.fromEntries(WRONG_KINDS.map((k) => [k, 0])) as AtScore["byKind"];
  for (const { object } of given) if (object.judged !== "hit") byKind[object.judged] += 1;
  const found = truths.filter((t) => t.mark === "found").length;
  const hit = given.filter((g) => g.mark === "hit").length;
  return {
    truths,
    given,
    found,
    missed: truths.length - found,
    hit,
    wrong: given.length - hit,
    byKind,
  };
}

/** The score a slider of 0.01 a step can be lowered to and still count an object of this score
 * (rounded down: an object of 0.437 is counted from 0.43, not 0.44). */
export function reach(score: number): number {
  return Math.floor(score * 100 + 1e-9) / 100;
}

/** A mark's line: true objects solid, objects given dashed, each in its own color. */
export const MARK_STYLE: Record<Mark, { color: string; dashed: boolean }> = {
  found: { color: "var(--chart-1)", dashed: false },
  missed: { color: "var(--chart-4)", dashed: false },
  hit: { color: "var(--chart-3)", dashed: true },
  wrong: { color: "var(--chart-2)", dashed: true },
};
