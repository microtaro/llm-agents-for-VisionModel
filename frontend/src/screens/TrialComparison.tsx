// Results first, then one trial's evidence. A row changes only the trial being read.
import { type ReactNode, useEffect, useRef } from "react";
import type { TrialPath, ObjectSet } from "@/api/types";
import { has, t } from "@/i18n";
import { go, showPath } from "@/lib/route";
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/useApi";
import { errorText } from "@/lib/errorText";
import { lossLines, trainingGroups, type LossSeries } from "@/lib/cards";
import { comparisonRoute, startingPair } from "@/lib/comparison";
import { learningWhere } from "@/lib/proposalReview";
import { OUTCOME_MARK } from "@/lib/map";

export function metricName(metric: string) {
  return has(`figure.axis.${metric}`) ? t(`figure.axis.${metric}`) : metric;
}

function Measure({
  label,
  value,
  scale,
  over = false,
}: {
  label: string;
  value: string | null;
  scale?: number;
  over?: boolean;
}) {
  return (
    <span className="flex min-w-0 flex-col items-end gap-0.5 @min-[48rem]:flex-row-reverse @min-[48rem]:items-center @min-[48rem]:gap-1.5">
      <span className="text-xs text-muted-foreground @min-[40rem]:sr-only">{label}</span>
      <span className={over ? "font-semibold text-failed" : undefined}>
        {value ?? <span className="text-xs text-muted-foreground">{t("path.unknown")}</span>}
        {over && <span>{t("card.usage.over")}</span>}
      </span>
      {scale !== undefined && (
        <span className="block h-1.5 w-full min-w-0 rounded-sm bg-track">
          <span
            className="block h-full rounded-sm bg-action/75"
            style={{ width: `${scale * 100}%` }}
          />
        </span>
      )}
    </span>
  );
}

export function TrialComparison({
  experimentId,
  paths,
  trial,
  conditions,
}: {
  experimentId: string;
  paths: TrialPath[];
  trial: number | undefined;
  conditions?: ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const frame = list.current;
    const chosen = frame?.querySelector("[aria-pressed=true]");
    if (!frame || !chosen) return;
    function showSelection() {
      if (!frame || !chosen) return;
      const bounds = frame.getBoundingClientRect();
      const item = chosen.getBoundingClientRect();
      if (item.top < bounds.top) frame.scrollTop += item.top - bounds.top;
      else if (item.bottom > bounds.bottom) frame.scrollTop += item.bottom - bounds.bottom;
    }
    showSelection();
    const watch = new ResizeObserver(showSelection);
    watch.observe(frame);
    watch.observe(chosen);
    return () => watch.disconnect();
  }, [trial, paths.length]);
  const trained = paths.filter((p) => p.measured && !p.measured.untrained && p.measured.steps);
  const selected = trial == null ? trained.at(-1) : trained.find((p) => p.trial === trial);
  const against = trained.find((p) => p.trial === selected?.card.base);
  const hasTraining = trained.length > 0;
  const hasGroups = paths.some((p) => trainingGroups(p.measured).length);
  const curves = useApi<ObjectSet<{ series?: LossSeries[] }>>(
    hasTraining ? `/v1/experiments/${experimentId}/objects/figure?name=trials_curve` : null,
  );
  const lines = lossLines(curves.previous ? [] : (curves.data?.items[0]?.series ?? []));
  if (!paths.length) return null;
  const pair = startingPair(paths, trial);
  const first = paths.find((p) => p.measured?.counts);
  const maxLatency = Math.max(...paths.map((p) => p.card.usage?.latency_ms ?? 0));
  const maxExtras = Math.max(...paths.map((p) => p.measured?.counts?.extra ?? 0));
  const single = paths.every(({ card }) => card.scored === 1 && card.runs === 1);
  const metric = t("path.avg", { metric: metricName(paths[0].metric) });
  const columns = first
    ? "grid-cols-[repeat(4,minmax(0,1fr))] @min-[40rem]:grid-cols-[minmax(0,2.6fr)_1.35fr_1.1fr_0.8fr_0.8fr_1fr_1fr]"
    : "grid-cols-[repeat(4,minmax(0,1fr))] @min-[40rem]:grid-cols-[minmax(0,2fr)_1.35fr_1.1fr_1fr_1fr]";
  return (
    <section
      data-comparison=""
      className="@container flex min-w-0 flex-col gap-1.5"
      aria-label={t("path.title")}
    >
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 className="m-0 text-heading">{t("path.title")}</h2>
        {single && <span className="text-xs text-muted-foreground">{t("path.single")}</span>}
        {pair && (
          <Button size="small" onClick={() => go(comparisonRoute(experimentId, pair.a, pair.b))}>
            {t("pair.open")}
          </Button>
        )}
        {selected && (
          <Button
            variant="link"
            className="text-xs"
            onClick={() =>
              go({
                screen: "objects",
                experimentId,
                type: "figure",
                id: null,
                title: "",
                where: learningWhere(
                  selected.trial,
                  against?.trial,
                  undefined,
                  undefined,
                  against ? selected.paired_effects?.seed : undefined,
                  against?.trial,
                ),
              })
            }
          >
            {t("summary.curves")}
          </Button>
        )}
        {curves.error && <span className="text-xs text-failed">{errorText(curves.error)}</span>}
        <details className="text-xs open:basis-full">
          <summary className="cursor-pointer text-action">{t("summary.conditions")}</summary>
          <div className="flex flex-col gap-1 py-1 text-muted-foreground">
            {conditions}
            <span>
              {t("path.scoreHelp")}{" "}
              {first?.measured?.count_score != null &&
                t("path.countHelp", { score: first.measured.count_score })}
            </span>
            {hasGroups && <span>{t("path.groupHelp")}</span>}
          </div>
        </details>
      </div>
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div
          aria-hidden
          className={`hidden items-end gap-3 bg-sheet px-3 py-1.5 text-right text-xs text-muted-foreground @min-[40rem]:grid ${columns}`}
        >
          <span className="text-left">{t("path.model")}</span>
          <span>{t("path.training")}</span>
          <span>{metric}</span>
          {first && (
            <>
              <span>{t("path.missed")}</span>
              <span>{t("path.extra")}</span>
            </>
          )}
          <span>{t("path.latency")}</span>
          <span>{t("path.memory")}</span>
        </div>
        <div ref={list} className="max-h-[min(24rem,45dvh)] overflow-y-auto @min-[40rem]:max-h-60">
          {paths.map(({ card, model, measured }) => {
            const selected = card.trial === trial;
            const latency = card.usage?.latency_ms;
            const extra = measured?.counts?.extra;
            const groups = trainingGroups(measured);
            const name = t("trial.number", { number: card.trial });
            return (
              <button
                type="button"
                key={card.trial}
                data-trial={card.trial}
                aria-pressed={selected}
                onClick={() => showPath(experimentId, card.trial)}
                className={`grid w-full cursor-pointer items-center gap-x-3 gap-y-1 border-t border-line px-3 py-1.5 text-right text-small tabular-nums focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action ${columns} ${selected ? "bg-selected ring-2 ring-inset ring-action" : "bg-surface hover:bg-hover"}`}
              >
                <span className="col-span-2 flex min-w-0 flex-wrap items-baseline gap-x-2 text-left @min-[40rem]:col-span-1">
                  <b className={selected ? "text-action" : undefined}>{name}</b>
                  {card.best && (
                    <span
                      title={t("map.best")}
                      className="text-xs font-semibold text-annotated-ink"
                    >
                      {t("path.top")}
                    </span>
                  )}
                  <span className="text-xs [overflow-wrap:anywhere]">
                    {model ?? t("path.unknown")}
                  </span>
                  {groups.length > 0 && (
                    <span
                      data-groups=""
                      title={t("path.groupHelp")}
                      className="flex w-full flex-wrap items-baseline gap-x-2 text-xs [overflow-wrap:anywhere]"
                    >
                      <span className="text-muted-foreground">{t("path.initialParams")}</span>
                      {groups.map((group, index) => (
                        <span key={index}>
                          {group.name} <b>{group.params.toLocaleString()}</b>
                        </span>
                      ))}
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap items-center justify-end gap-1 text-xs">
                  <span className="sr-only">{t("path.training")}</span>
                  {lines.has(String(card.trial)) && (
                    <svg
                      viewBox="0 0 100 20"
                      className="h-5 w-16 shrink-0 text-action"
                      role="img"
                      aria-label={t("summary.loss")}
                    >
                      <title>{t("summary.loss")}</title>
                      <polyline
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.5}
                        points={lines.get(String(card.trial))}
                      />
                    </svg>
                  )}
                  {measured?.untrained
                    ? t("path.untrained")
                    : measured?.steps
                      ? t("path.steps", { count: measured.steps })
                      : t("path.unknown")}
                </span>
                <span className="flex flex-col">
                  <span className="text-xs text-muted-foreground @min-[40rem]:sr-only">
                    {metric}
                  </span>
                  <b title={t(`map.outcome.${card.outcome}`)}>
                    <span aria-hidden style={{ color: OUTCOME_MARK[card.outcome].color }}>
                      {OUTCOME_MARK[card.outcome].sign}{" "}
                    </span>
                    {card.mean?.toFixed(4) ?? t("path.noScore")}
                  </b>
                  <span className={single ? "sr-only" : "text-xs text-muted-foreground"}>
                    {t("path.run", { scored: card.scored, runs: card.runs })}
                  </span>
                </span>
                {first && (
                  <>
                    <Measure
                      label={t("path.missed")}
                      value={measured?.counts?.missed.toString() ?? null}
                    />
                    <Measure
                      label={t("path.extra")}
                      value={extra?.toString() ?? null}
                      scale={maxExtras && extra !== undefined ? extra / maxExtras : undefined}
                    />
                  </>
                )}
                <Measure
                  label={t("path.latency")}
                  value={latency?.toFixed(2) ?? null}
                  scale={maxLatency && latency != null ? latency / maxLatency : undefined}
                  over={(card.limits.latency_ms?.margin ?? 0) < 0}
                />
                <Measure
                  label={t("path.memory")}
                  value={card.usage?.memory_mb?.toFixed(1) ?? null}
                  over={(card.limits.memory_mb?.margin ?? 0) < 0}
                />
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
