// The arguments of a saved tool call, before any result is opened.
import type { AgentCall, TaskAxes } from "@/api/types";
import { has, t } from "@/i18n";
import { textOf } from "./values";
import { figureTitle } from "./figures";

export function callName(call: AgentCall, axes: TaskAxes | null) {
  const args = call.arguments;
  const type = call.tool === "look" ? "figure" : args.type;
  const where = call.tool === "look" ? args : ((args.where ?? {}) as Record<string, unknown>);
  if (type === "figure" && typeof where.name === "string" && has(`figure.${where.name}`))
    return figureTitle(where, axes);
  if (typeof type !== "string" || !has(`object.${type}`))
    return has(`tool.${call.tool}`) ? t(`tool.${call.tool}`) : call.tool;
  const label = t(`object.${type}`);
  if (where.a && where.b) return `${label} · ${textOf(where.a)} / ${textOf(where.b)}`;
  const n = where.number ?? where.trial ?? args.id;
  return n ? `${label} · ${textOf(n).slice(0, 8)}` : label;
}

export function archiveRoute(experimentId: string, call: AgentCall, proposal?: string) {
  return {
    screen: "objects",
    type: "agent_call",
    experimentId,
    id: null,
    where: { ...(proposal ? { before_proposal: proposal } : {}), call: call.id },
    title: t("archive.number", { id: call.id }),
  } as const;
}

/** Start on a sheet actually sent, then the most recent figure, then the last
 * successful read. This order is for browsing only, never a claim about grounds. */
export function initialCall(calls: AgentCall[]) {
  const recent = [...calls].reverse();
  return (
    recent.find((c) => c.ok && c.sheets > 0) ??
    recent.find((c) => c.ok && (c.tool === "look" || c.arguments.type === "figure")) ??
    recent.find((c) => c.ok)
  );
}

/** Older comparisons did not repeat their trial numbers in the answer. Never
 * re-score or derive a missing verdict to display an archived comparison. */
export function recordedComparison(record: Record<string, unknown>, args: Record<string, unknown>) {
  if (record.missing) return record;
  const where = args.where as { a?: unknown; b?: unknown } | undefined;
  const numbers = record.numbers ?? [where?.a, where?.b];
  if (
    !Array.isArray(numbers) ||
    numbers.length !== 2 ||
    !numbers.every((n) => Number.isInteger(n) && n > 0)
  )
    return null;
  const paired = record.paired as { interval95?: unknown; runs?: unknown } | undefined;
  if (
    !paired ||
    ![paired.interval95, paired.runs].every(
      (v) => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite),
    )
  )
    return null;
  if (
    !Number.isFinite(record.diff) ||
    ![record.a, record.b].every((side) => {
      const info = side as { mean?: number; spread?: number | null } | undefined;
      return (
        info && Number.isFinite(info.mean) && (info.spread === null || Number.isFinite(info.spread))
      );
    })
  )
    return null;
  return { ...record, numbers };
}

/** read(id) returns the record directly. A query returns a set. Adapt the
 * shape for display only and leave the exact stored response intact. */
export function recordedData(call: Pick<AgentCall, "tool" | "arguments" | "given">) {
  const data = call.given?.data;
  const { id, type } = call.arguments;
  if (
    call.tool !== "read" ||
    !id ||
    typeof type !== "string" ||
    !data ||
    (Array.isArray(data.items) && data.type === type)
  )
    return data;
  return { type, items: [data as Record<string, unknown>] } as typeof data;
}
