import { ArrowUpRight, ChartLine } from "lucide-react";
import type { ObjectSet } from "@/api/types";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { scoreText, curveSummary, selectionSummary } from "@/lib/experimentReading";
import { learningWhere, type LearningFigure } from "@/lib/proposalReview";
import { go, whereQuery } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { type Desk, experimentPage } from "@/lib/workspace";
import { metricName } from "./TrialComparison";
import { Metrics, muted } from "./WorkSelection";

export function SelectionCaution({ desk, brief = false }: { desk: Desk; brief?: boolean }) {
  const { warning, scope } = selectionSummary(desk) ?? {};
  if (!warning) return null;
  return (
    <span data-caution={warning.kind}>
      {scope && (
        <b className="block text-small">
          {scope.all != null
            ? t("synthesis.allRuns", { n: scope.all })
            : t("synthesis.representative", { n: scope.seed! })}
        </b>
      )}
      {warning.kind === "constant"
        ? t("synthesis.metricOnly", { name: warning.name, n: warning.n })
        : warning.kind === "missed"
          ? t("depth.allMissed", { n: warning.n, cut: warning.cut })
          : t(brief ? "depth.noMiss" : "synthesis.noRoom")}
    </span>
  );
}

export function SelectionResult({
  desk: d,
  count,
  target,
  brief = false,
  warningInTitle = false,
}: {
  desk: Desk;
  count?: number;
  target?: number | null;
  brief?: boolean;
  warningInTitle?: boolean;
}) {
  const summary = selectionSummary(d);
  if (!summary) return null;
  const { warning, scope, explanation, compared, runs, untrained } = summary;
  const m = d.path?.measured;
  return (
    <div className="flex min-w-0 flex-col gap-3" data-selection="">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h3 className="m-0 text-heading">
          {t(brief ? (compared ? "flow.compared" : "flow.measure") : "synthesis.measure")}
        </h3>
        {brief && count != null && (
          <span className={muted}>{t("synthesis.selection", { n: count })}</span>
        )}
        {d.trial && (
          <span className="font-semibold text-action">
            {compared && d.against
              ? t("desk.pair", { a: d.against, b: d.trial })
              : t("trial.number", { number: d.trial })}
          </span>
        )}
      </div>
      {d.path?.card.mean != null && (
        <Metrics brief={brief} desk={{ path: d.path, base: compared ? d.base : undefined }} />
      )}
      <div className={muted + " flex flex-wrap gap-x-3 gap-y-1 empty:hidden"}>
        {target != null && (
          <span>
            {t("desk.target", {
              target: brief && d.path ? scoreText(d.path.metric, target) : target,
            })}
          </span>
        )}
        {runs && !(brief && scope?.all === runs.total) && (
          <span>{t("synthesis.scored", runs)}</span>
        )}
        {untrained && <span>{t("desk.untrained")}</span>}
        {explanation && (
          <span data-measure-state={explanation}>
            {t(
              brief && explanation === "within" ? "depth.uncertain" : `map.outcome.${explanation}`,
            )}
          </span>
        )}
      </div>
      {m && !brief && (
        <div className={muted + " flex flex-wrap gap-x-2"}>
          {count != null && <span>{t("synthesis.selection", { n: count })}</span>}
          {m.counts && m.count_score != null && (
            <span>
              {t("synthesis.truth", { n: m.counts.found + m.counts.missed, cut: m.count_score })}
            </span>
          )}
        </div>
      )}
      {warning && !warningInTitle && (
        <p className="m-0 rounded-md bg-draft px-3 py-2 text-body leading-relaxed">
          <SelectionCaution desk={d} brief={brief} />
        </p>
      )}
    </div>
  );
}

export function SelectionCurve({ desk: d, brief = false }: { desk: Desk; brief?: boolean }) {
  const run = d.path?.measured;
  const query = new URLSearchParams(
    whereQuery(learningWhere(d.trial!, undefined, "val_select", undefined, d.route.seed)),
  );
  const read = useApi<ObjectSet<LearningFigure & { missing?: string }>>(
    run?.steps && !run.untrained
      ? `/v1/experiments/${d.route.experimentId}/objects/figure?${query}`
      : null,
    d.path?.card.scored === d.path?.card.runs ? "saved" : 0,
  );
  if (!run?.steps || run.untrained) return null;
  const data = read.previous ? null : read.data?.items[0];
  if (read.error)
    return (
      <p className="text-failed" role="alert">
        {errorText(read.error)}
      </p>
    );
  if (!data)
    return (
      <p className={muted} role="status">
        {t("desk.loading")}
      </p>
    );
  const source =
    data.observation?.series === "val_select"
      ? data.observation.sources.find((row) => row.trial === d.trial)
      : undefined;
  const curve = source && curveSummary(source);
  if (!source || !curve)
    return (
      <span className={muted}>
        {data.missing ? t(`missing.${data.missing}`) : t("desk.nMissing")}
      </span>
    );
  const { low, high, coords, first, last, start, end, peak } = curve;
  const metric = metricName(source.metric);
  const graph = (
    <svg
      className={
        brief ? "h-14 min-w-24 flex-1 text-action" : "h-16 w-full overflow-visible text-action"
      }
      role="img"
      aria-label={t("synthesis.chart", { metric, high, low })}
      viewBox="0 0 300 68"
      preserveAspectRatio="none"
    >
      <path d="M10 10H290 M10 58H290" stroke="var(--color-line)" strokeDasharray="3 3" />
      <polyline
        points={coords.map((c) => c.join(",")).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
      {coords.map(([x, y], i) =>
        coords.length <= 20 || !i || i === coords.length - 1 ? (
          <circle key={i} cx={x} cy={y} r="3.3" fill="currentColor" />
        ) : null,
      )}
    </svg>
  );
  if (brief)
    return (
      <button
        type="button"
        data-summary-curve=""
        onClick={() => go(experimentPage(d, "learning"), "visit")}
        className="flex min-h-20 w-full cursor-pointer flex-wrap items-center gap-x-6 gap-y-2 rounded-lg border border-line bg-sheet px-4 py-3 text-left tabular-nums hover:border-action"
      >
        <span className="flex flex-col gap-1">
          <b className="text-body">
            {source.seed == null
              ? t("synthesis.training")
              : t("depth.chartLabel", { trial: d.trial!, n: source.seed })}
          </b>
          <span className={muted}>
            {first[0] === 0 ? t("synthesis.atZero") : t("desk.steps", { n: first[0] })}{" "}
            {last !== first && <>→ {t("desk.steps", { n: last[0] })}</>}
          </span>
        </span>
        {graph}
        <span className="flex flex-col items-end gap-1 text-body">
          <span>
            {metric}　{scoreText(source.metric, first[1])}
            {first !== last && " → " + scoreText(source.metric, last[1])}
          </span>
          {start && end && start !== end && (
            <span className={muted}>
              {t("path.extra")} {start.extra} → {end.extra}
            </span>
          )}
          {start && end && peak != null && peak > Math.max(start.missed, end.missed) && (
            <b className="text-small text-failed">
              {t("path.missed")} · {t("synthesis.interim", { n: peak })}
            </b>
          )}
        </span>
        <ArrowUpRight className="size-4 text-action" aria-hidden />
      </button>
    );
  return (
    <button
      type="button"
      data-summary-curve=""
      onClick={() => go(experimentPage(d, "learning"), "visit")}
      className="group flex w-full min-w-0 cursor-pointer flex-col gap-2 rounded-lg border border-line bg-sheet px-4 py-3 text-left tabular-nums hover:border-action"
    >
      <span className="flex w-full flex-wrap items-center gap-2">
        <ChartLine className="size-4 text-action" aria-hidden />
        <b className="text-heading">{t("synthesis.training")}</b>
        {source.seed != null && (
          <span className={muted}>{t("learn.seed", { seed: source.seed })}</span>
        )}
        <ArrowUpRight className="ml-auto size-4 text-action" aria-hidden />
      </span>
      <span className="grid w-full items-center gap-4 @min-[40rem]:grid-cols-[minmax(10em,1fr)_1.65fr]">
        <span>
          <span className="block text-small text-muted-foreground">
            {t("desk.select")} · {metric}
          </span>
          <b className="whitespace-nowrap text-large">
            {first[1].toFixed(4)}
            {first !== last && " → " + last[1].toFixed(4)}
          </b>
          {start && end && start !== end && (
            <span className="mt-1 block text-small">
              {t("path.missed")} {start.missed} → {end.missed}
              {peak != null && peak > Math.max(start.missed, end.missed) && (
                <b className="mt-0.5 block w-fit text-failed">
                  {t("synthesis.interim", { n: peak })}
                </b>
              )}
              <span className="block">
                {t("path.extra")} {start.extra} → {end.extra}
              </span>
            </span>
          )}
        </span>
        <span className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-1 text-small text-muted-foreground">
          <span className="flex flex-col justify-between py-0.5">
            <span>{high.toFixed(4)}</span>
            {low !== high && <span>{low.toFixed(4)}</span>}
          </span>
          {graph}
          <span className="col-start-2 flex justify-between">
            <span>{first[0] === 0 ? t("synthesis.atZero") : t("desk.steps", { n: first[0] })}</span>
            {first !== last && <span>{t("desk.steps", { n: last[0] })}</span>}
          </span>
        </span>
      </span>
      {!d.base && start?.found && !start.missed ? (
        <span className={muted}>{t("synthesis.startClear")}</span>
      ) : null}
    </button>
  );
}
