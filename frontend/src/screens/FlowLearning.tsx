import { ArrowUpRight, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { learningSeries } from "@/lib/experimentFlow";
import { scoreText, selectionSummary } from "@/lib/experimentReading";
import { learningWhere, type Trace } from "@/lib/proposalReview";
import { go } from "@/lib/route";
import type { Desk } from "@/lib/workspace";
import { flowMetric } from "./FlowResults";
import { figureAt } from "./TrialLearning";
import { muted } from "./WorkSelection";

export function FlowLearning({
  desk: d,
  trace,
  loss,
}: {
  desk: Desk;
  trace: Trace;
  loss: boolean;
}) {
  const { steps, lines, xAt } = learningSeries(trace);
  const { trial, seed } = trace;
  const step = d.route.step ?? steps.at(-1);
  const i = steps.indexOf(step!);
  const select = (value: number) => {
    if (value !== step) go({ ...d.route, step: value }, "select");
  };
  const open = (against?: number) => {
    const focus = step == null || i < 0 ? undefined : { trial, step, call: trace.call };
    figureAt(
      d.route.experimentId,
      learningWhere(trial, against, "val_select", focus, d.route.seed, against),
    );
  };
  const base =
    selectionSummary(d)?.compared && d.base?.measured?.steps && !d.base.measured.untrained
      ? d.base.trial
      : undefined;
  if (!steps.length) return <span className={muted}>{t("flow.noReading")}</span>;
  return (
    <div data-flow-chart="" className="flex min-w-0 flex-col gap-2 tabular-nums">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <b>{t("flow.time", { n: trial })}</b>
        {seed != null && <span className={muted}>{t("learn.seed", { seed })}</span>}
        <div className="ml-auto flex items-center gap-1">
          <Button
            size="small"
            variant="link"
            aria-label={t("desk.step", { n: steps[Math.max(0, i - 1)] })}
            disabled={i <= 0}
            onClick={() => select(steps[i - 1])}
          >
            <ChevronLeft className="size-4" />
          </Button>
          <b data-flow-step={step} className="text-action" aria-live="polite">
            {t("desk.step", { n: step! })}
          </b>
          <Button
            size="small"
            variant="link"
            aria-label={t("desk.step", { n: steps[Math.min(i + 1, steps.length - 1)] })}
            disabled={i >= steps.length - 1}
            onClick={() => select(steps[i + 1])}
          >
            <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>
      {i < 0 && <span role="status">{t("flow.noReading")}</span>}
      <div className="grid min-w-0 grid-cols-[minmax(5rem,24%)_1fr_minmax(4rem,16%)] items-center gap-x-2 gap-y-1 text-small">
        <span className={muted}>{t("flow.wide")}</span>
        <span />
        <span className={"text-right " + muted}>{t("flow.selected")}</span>
        {lines.map(({ key, points, low, high }) => {
          const title = key === "score" ? flowMetric(d.path!.task, trace.metric) : t(`path.${key}`);
          const show = (value: number) =>
            key === "score" ? scoreText(trace.metric, value) : String(value);
          const active = points.find((p) => p.step === step);
          const first = points[0],
            last = points.at(-1)!;
          return (
            <div key={key} data-flow-series={key} className="contents">
              <div>
                <b>{title}</b>
                <div className={muted}>
                  {show(first.value)} → {show(last.value)}
                </div>
              </div>
              <div className="relative ml-12 h-14 border-y border-line bg-surface">
                <div className="absolute right-full mr-2 flex h-full flex-col justify-between whitespace-nowrap text-right text-muted-foreground">
                  <span>{show(high)}</span>
                  <span>{low === high ? null : show(low)}</span>
                </div>
                <svg
                  viewBox="0 0 100 50"
                  preserveAspectRatio="none"
                  className="absolute inset-0 size-full"
                  aria-hidden
                >
                  <polyline
                    points={points.map((p) => p.x + "," + p.y).join(" ")}
                    fill="none"
                    stroke="var(--chart-1)"
                    strokeWidth="2"
                    vectorEffect="non-scaling-stroke"
                  />
                  {i >= 0 && (
                    <line
                      x1={xAt(step!)}
                      x2={xAt(step!)}
                      y1="0"
                      y2="50"
                      stroke="var(--action)"
                      strokeDasharray="3 3"
                      vectorEffect="non-scaling-stroke"
                    />
                  )}
                </svg>
                {points.length <= 60 &&
                  points.map((p) => (
                    <i
                      key={p.step}
                      className="pointer-events-none absolute size-1.5 -translate-1/2 rounded-full bg-[var(--chart-1)]"
                      style={{ left: p.x + "%", top: 2 * p.y + "%" }}
                    />
                  ))}
                {active && (
                  <i
                    className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full bg-action ring-2 ring-sheet"
                    style={{ left: active.x + "%", top: 2 * active.y + "%" }}
                  />
                )}
                <input
                  type="range"
                  min={0}
                  max={1000}
                  step={1}
                  value={i < 0 ? 0 : Math.round(xAt(step!) * 10)}
                  className="absolute inset-0 m-0 size-full cursor-pointer opacity-0 focus-visible:opacity-80"
                  aria-label={title + " · " + t("flow.graphPick")}
                  aria-valuetext={i < 0 ? t("flow.noReading") : t("desk.step", { n: step! })}
                  onKeyDown={(e) => {
                    const dir = ["ArrowLeft", "ArrowDown"].includes(e.key)
                      ? -1
                      : ["ArrowUp", "ArrowRight"].includes(e.key)
                        ? 1
                        : 0;
                    if (dir) {
                      e.preventDefault();
                      if (steps[i + dir] != null) select(steps[i + dir]);
                    }
                  }}
                  onChange={(e) => {
                    const x = Number(e.target.value) / 10;
                    select(
                      steps.reduce((a, b) =>
                        Math.abs(xAt(a) - x) <= Math.abs(xAt(b) - x) ? a : b,
                      ),
                    );
                  }}
                />
              </div>
              <div className="text-right">
                <strong className="text-body text-action">
                  {active ? show(active.value) : "—"}
                </strong>
              </div>
            </div>
          );
        })}
        <span className={muted}>{t("synthesis.checkpoint")}</span>
        <div className="ml-12 flex justify-between text-muted-foreground">
          <span>{steps[0]}</span>
          {steps.length > 1 && <span>{steps.at(-1)}</span>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4">
        <Button variant="link" data-flow-precise="" onClick={() => open()}>
          {t("flow.graph")}
          <ArrowUpRight className="size-4" />
        </Button>
        {base != null && (
          <Button variant="link" data-flow-overlay="" onClick={() => open(base)}>
            {t("flow.parentCurves", { n: base })}
          </Button>
        )}
        {loss && (
          <Button
            variant="link"
            data-flow-loss=""
            onClick={() =>
              figureAt(
                d.route.experimentId,
                learningWhere(trial, undefined, "loss", undefined, d.route.seed),
              )
            }
          >
            {t("flow.loss")}
          </Button>
        )}
      </div>
    </div>
  );
}
