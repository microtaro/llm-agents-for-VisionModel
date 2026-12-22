import type { ChangeValues } from "@/api/types";
import { t } from "@/i18n";

function said(value: unknown): string {
  if (value === null || value === undefined) return t("change.none");
  if (Array.isArray(value)) return value.map(said).join(t("text.list"));
  if (typeof value === "number") return value.toLocaleString();
  return typeof value === "string" ? value : JSON.stringify(value);
}

/** A change in words: who did what, before and after, and why when said. */
export function changeText(c: ChangeValues): string {
  const via = !c.via || c.via === "program" ? t("change.program") : c.via;
  const text = t(`change.kind.${c.kind}`, {
    via,
    target: said(c.target),
    before: said(c.before),
    after: said(c.after),
  });
  return c.why ? t("change.why", { text, why: c.why }) : text;
}

/** Each param group's learning rate as its own line, in the order the groups first appear (a
 * group added in the middle of a run starts where it was added). */
export function lrLines<P extends { lr: Record<string, number> }>(
  points: P[],
  x: (p: P) => number,
): { group: string; points: { x: number; y: number }[] }[] {
  const lines = new Map<string, { x: number; y: number }[]>();
  for (const p of points) {
    for (const [group, y] of Object.entries(p.lr)) {
      if (!lines.has(group)) lines.set(group, []);
      lines.get(group)?.push({ x: x(p), y });
    }
  }
  return [...lines].map(([group, pts]) => ({ group, points: pts }));
}
