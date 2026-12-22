// A trial card's words (definition 10, the trial cards; annotation's RunCardView): the base and its
// mean, what the trial changed, what came of it, and its run's time, latency and memory against
// the plan's limits. The facts are the server's (facts.cards_of); here only how they are said.
import type { MeasuredOn, TrialCard, TrialPath } from "@/api/types";
import { t } from "@/i18n";
import { clock } from "@/lib/now";

const score = (value: number) => value.toFixed(3);

/** A zero-epoch evaluation can still configure an optimizer. */
export function trainingGroups(run: TrialPath["measured"]) {
  return run?.steps && !run.untrained ? (run.initial_groups ?? []) : [];
}

/** The trial's mean and the runs' spread, or why it has none. */
export function resultText(card: TrialCard): string {
  if (card.mean === null) return t(`map.outcome.${card.outcome}`);
  return card.spread === null
    ? t("card.mean", { mean: score(card.mean) })
    : t("card.meanSpread", { mean: score(card.mean), spread: score(card.spread) });
}

/** The difference from the base's mean, signed (a minus sign, not a hyphen); null without one. */
export function diffText(card: TrialCard): string | null {
  if (card.diff === null) return null;
  const sign = card.diff > 0 ? "+" : card.diff < 0 ? "−" : "±";
  return t("card.diff", { diff: `${sign}${score(Math.abs(card.diff))}` });
}

/** What its program changed from its base's: lines added and removed. */
export function linesText(card: TrialCard): string {
  if (card.added === null || card.removed === null) return t("card.lines.first");
  return t("card.lines", { added: card.added, removed: card.removed });
}

/** The model's items that changed from its base's in the records, by the plan's names. */
export function modelText(card: TrialCard): string | null {
  const changes = card.model_changes;
  if (!changes) return null;
  if (!changes.changed.length) return t("card.model.same");
  return t("card.model.changed", {
    items: changes.changed.map((item) => t(`plan.changeable.${item}`)).join(t("text.list")),
  });
}

/** The changed items its plan (as it was when the trial was decided) did not leave to the worker. */
export function outsideText(card: TrialCard): string | null {
  const outside = card.model_changes?.outside ?? [];
  if (!outside.length) return null;
  return t("card.model.outside", {
    items: outside.map((item) => t(`plan.changeable.${item}`)).join(t("text.list")),
  });
}

export interface Badge {
  key: string;
  text: string;
  /** Over the plan's limit. */
  over: boolean;
}


export function measuredOn(on: MeasuredOn | null | undefined): string {
  if (!on) return "";
  return on.gpu
    ? t("card.usage.onGpu", { name: on.gpu })
    : t("card.usage.onCpu", { threads: String(on.threads) });
}

/** The chosen run's training time, latency and memory, each over its limit or not. */
export function usageBadges(card: TrialCard): Badge[] {
  const usage = card.usage;
  if (!usage) return [];
  const over = (key: string) => (card.limits[key]?.margin ?? 0) < 0;
  const badges: Badge[] = [];
  if (usage.wall_seconds !== null)
    badges.push({
      key: "wall",
      text: t("card.usage.wall", { time: clock(usage.wall_seconds) }),
      over: false,
    });
  if (usage.latency_ms !== null)
    badges.push({
      key: "latency_ms",
      text: t("card.usage.latency", {
        ms: usage.latency_ms.toFixed(2),
        on: measuredOn(usage.measured_on),
      }),
      over: over("latency_ms"),
    });
  if (usage.memory_mb !== null)
    badges.push({
      key: "memory_mb",
      text: t("card.usage.memory", { mb: usage.memory_mb.toFixed(0) }),
      over: over("memory_mb"),
    });
  return badges;
}

/** The plan's items that say otherwise now than when the trial was decided. */
export function planChangedText(card: TrialCard): string | null {
  if (!card.plan_changed.length) return null;
  return t("card.planChanged", {
    items: card.plan_changed.map((item) => t(`plan.item.${item}`)).join(t("text.list")),
  });
}

/** The comparison is calculated on unrounded means. Show all four reported decimals. */
export function signed(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
  return sign + Math.abs(value).toFixed(4);
}

/** A point and its paired interval on a symmetric scale, in percent. */
export function differencePositions(diff: number, [low, high]: [number, number]) {
  const half = Math.max(Math.abs(low), Math.abs(high), Math.abs(diff), 0.0001);
  const pos = (v: number) => 50 + (v / half) * 46;
  return { left: pos(low), width: pos(high) - pos(low), point: pos(diff) };
}

export function sampleText(a: number, b: number): string {
  return t(a === 1 && b === 1 ? "compare.imagesOnly" : "compare.imagesRuns");
}

export type LossSeries = { key: string; points: { x: number; y: number }[] };
/** Loss sparklines for the comparison share a scale. Keep the unsmoothed samples. */
export function lossLines(series: LossSeries[]) {
  const out = new Map<string, string>();
  let low = Infinity,
    high = -Infinity;
  for (const s of series)
    for (const { y } of s.points) {
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
  for (const s of series) {
    if (s.points.length < 2) continue;
    out.set(
      s.key,
      s.points
        .map(({ x, y }) => `${x},${high === low ? 10 : 1 + ((high - y) / (high - low)) * 18}`)
        .join(" "),
    );
  }
  return out;
}
