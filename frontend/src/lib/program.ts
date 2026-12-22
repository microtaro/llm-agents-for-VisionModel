// Changes in the proposed or executed source. The recorded network is a different figure.
import type { Proposal, Shown } from "@/api/types";
import { rangeWhere, type Review } from "./proposalReview";

export interface DeclaredLayer {
  kind: string;
  code: string;
  line: number;
  inputs?: number;
  outputs?: number;
  kernel?: number;
  params?: number;
  dimensions?: [number | string, number | string];
  normalized_shape?: number[];
}

export interface LayerChange {
  inserted?: number | null;
  before: DeclaredLayer[];
  after: DeclaredLayer[];
  frozen: string[];
  sites: { method: string; line: number; code: string }[];
}

type Literal = string | number | boolean | null;
export interface Edit {
  id: string;
  kind: "constant" | "model" | "keyword" | "layer" | "group";
  field: string;
  scope: string;
  target: string;
  before: Literal;
  after: Literal;
  line: number | null;
  before_line: number | null;
  network?: LayerChange;
}
export interface DiffLine {
  kind: "added" | "removed" | "same" | "hunk";
  text: string;
}

export interface Program {
  base: number | null;
  trial: number | null;
  proposal?: string;
  title?: string;
  review?: Review;
  grounds?: Shown[];
  expected_images?: { image: string; change: string }[] | null;
  state?: Proposal["state"];
  decided_by?: Proposal["decided_by"];
  decline_reason?: string | null;
  agent?: Proposal["agent"];
  chat_id?: number | null;
  edits?: Edit[] | null;
  initial?: Edit[] | null;
  edit?: string;
  lines: DiffLine[];
}

export function programWhere(data: Program, edit?: Edit) {
  return {
    name: "trial_program",
    ...(data.proposal ? { proposal: data.proposal } : { trial: data.trial! }),
    ...(data.review?.series ? { series: data.review.series } : {}),
    ...rangeWhere(
      data.review?.point
        ? { ...data.review.point, from_step: data.review.from_point?.step }
        : undefined,
    ),
    ...(edit ? { edit: edit.id } : {}),
  };
}

export function editScale({ before, after }: Pick<Edit, "before" | "after">) {
  if (typeof before !== "number" || typeof after !== "number" || before < 0 || after < 0)
    return null;
  const max = Math.max(before, after);
  if (!max) return null;
  return { before: before / max, after: after / max };
}

export function editName(edit: Edit) {
  return [edit.target, edit.field].filter(Boolean).join(".");
}

/** Read the line numbers already in the server's unified diff. */
export function sourceLines(lines: DiffLine[]) {
  let before = 1,
    after = 1;
  return lines.map((line) => {
    if (line.kind === "hunk") {
      const match = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line.text);
      if (match) {
        before = Number(match[1]);
        after = Number(match[2]);
      }
      return { ...line, prev: null, line: null };
    }
    return {
      ...line,
      prev: line.kind === "added" ? null : before++,
      line: line.kind === "removed" ? null : after++,
    };
  });
}

/** Draw the declared input and output channel counts on one scale for both sides. */
export function channelScale(change: LayerChange) {
  let ceiling = 0;
  for (const block of [...change.before, ...change.after]) {
    if (block.kind === "Conv2d" && block.inputs && block.outputs)
      ceiling = Math.max(ceiling, block.inputs, block.outputs);
  }
  return (n: number) => (ceiling ? (18 * n) / ceiling : 0);
}
