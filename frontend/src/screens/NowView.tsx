// An experiment now (definition 3, 10): whose turn it is, what moves, the budget used, each trial
// going as its bar (what it aims at, how far, stop), and under it each run with how far it is and
// the loss of its records so far. The facts are the server's one place (progress.now) and the
// words lib/now's; the progress dialog and a set shown both draw it here.
import { lrLines } from "@/lib/changes";
import type { ReactNode } from "react";
import type { ExperimentNow, RunNow } from "@/api/types";
import ExperimentChart from "@/components/ExperimentChart";
import { seriesColor } from "@/components/charts";
import { t } from "@/i18n";
import { useNow } from "@/lib/elapsed";
import {
  budgetText,
  changeMarks,
  epochText,
  experimentStopping,
  runText,
  runsOf,
  turnTexts,
  watchSeries,
} from "@/lib/now";
import { TrialBar } from "./TrialBar";

/** A run going or waiting: which it is and how far, and the loss of its records so far: by
 * epoch, on to the epochs its program plans, with the point it is at now marked. */
function RunGoing({
  run,
  nowMs,
  watching,
}: {
  run: RunNow;
  nowMs: number;
  watching: ExperimentNow["watching"];
}) {
  const steps = run.steps ?? [];
  const last = run.last;
  const name = t("now.run.chart", { trial: run.trial, run: run.run });
  // The thinned steps may leave the newest out: the line ends where the run is now.
  const shown = [...steps, ...(last && steps.at(-1)?.step !== last.step ? [last] : [])].filter(
    (s) => s.epoch != null,
  );
  const points = shown.map((s) => ({ x: s.epoch as number, y: s.loss }));
  const marks = changeMarks(run);
  return (
    <div className="flex flex-col gap-1">
      <p className="m-0 tabular-nums">{runText(run, nowMs)}</p>
      {run.state === "running" &&
        (points.length ? (
          <ExperimentChart
            title={name}
            series={[{ name, color: seriesColor(0), points }]}
            xLabel={t("figure.axis.epoch")}
            yLabel={t("figure.axis.loss")}
            until={run.epochs ?? undefined}
            marks={marks}
            now={
              last?.epoch != null
                ? {
                    x: last.epoch,
                    y: last.loss,
                    label: t("now.run.point", {
                      epoch: epochText(last.epoch),
                      loss: last.loss.toFixed(3),
                    }),
                  }
                : undefined
            }
          />
        ) : (
          <p className="m-0 text-xs text-muted-foreground">
            {t(`missing.${run.missing ?? "no_epoch"}`)}
          </p>
        ))}
      {run.state === "running" && points.length > 0 && (
        <ExperimentChart
          title={t("now.lr.title", { trial: run.trial, run: run.run })}
          series={lrLines(shown, (s) => s.epoch as number).map((line, k) => ({
            name: t("training.lrGroup", { group: line.group }),
            color: seriesColor(2 + k),
            points: line.points,
          }))}
          xLabel={t("figure.axis.epoch")}
          yLabel={t("figure.axis.lr")}
          until={run.epochs ?? undefined}
          marks={marks}
        />
      )}
      {run.state === "running" && <RunWatch run={run} watching={watching} />}
    </div>
  );
}


function RunWatch({ run, watching }: { run: RunNow; watching: ExperimentNow["watching"] }) {
  const { points, target, failed } = watchSeries(run, watching);
  const name = t("now.watch.series", { metric: watching.metric });
  return (
    <div className="flex flex-col gap-1">
      {points.length ? (
        <ExperimentChart
          title={t("now.watch.title", { trial: run.trial, run: run.run, metric: watching.metric })}
          series={[
            { name, color: seriesColor(1), points },
            ...(target.length
              ? [
                  {
                    name: t("now.watch.target", { target: String(watching.target) }),
                    color: seriesColor(3),
                    points: target,
                  },
                ]
              : []),
          ]}
          xLabel={t("figure.axis.epoch")}
          yLabel={t("now.watch.axis", { metric: watching.metric })}
          until={run.epochs ?? undefined}
          metric
          marks={changeMarks(run)}
        />
      ) : (
        <p className="m-0 text-xs text-muted-foreground">{t("now.watch.none")}</p>
      )}
      {failed.length > 0 && (
        <p className="m-0 text-xs text-failed">
          {t("now.watch.failed", { epochs: failed.join(t("text.list")) })}
        </p>
      )}
    </div>
  );
}

export function NowView({
  now,
  actions,
  experimentId,
}: {
  now: ExperimentNow;
  actions?: ReactNode;
  /** The experiment it is of, for a trial's stop; none: shown only. */
  experimentId?: string;
}) {
  const nowMs = useNow(now.runs.some((r) => r.state === "running"));
  const { budget, reasons } = now.status;
  const summary =
    experimentId &&
    now.turns.length === 1 &&
    now.turns[0] === "person" &&
    !now.person.questions &&
    !now.steward_failures?.gave_up &&
    reasons.length > 0 &&
    reasons.every((r) => ["budget", "plateau", "stopped", "target"].includes(r.code));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {summary ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-small font-semibold">
              <span className="size-2.5 rounded-sm bg-muted-foreground" aria-hidden />
              {t("summary.stopped")}
            </span>
            {budget.runs != null && budget.runs > 0 && (
              <div className="flex items-center gap-1.5 text-small tabular-nums">
                <span aria-hidden className="h-1.5 w-20 overflow-hidden rounded-full bg-track">
                  <span
                    className="block h-full bg-muted-foreground"
                    style={{ width: `${Math.min(100, (budget.used / budget.runs) * 100)}%` }}
                  />
                </span>
                {t("going.budget", { used: budget.used, runs: budget.runs })}
              </div>
            )}
            <details className="text-small open:order-last open:basis-full">
              <summary className="cursor-pointer text-action">
                {reasons.map((r) => t(`going.code.${r.code}`)).join(" · ")}
              </summary>
              {turnTexts(now).map((words) => (
                <p key={words} className="m-0 mt-1">
                  {words}
                </p>
              ))}
              <span className="text-xs text-muted-foreground">{budgetText(budget)}</span>
            </details>
          </>
        ) : (
          <>
            {turnTexts(now).map((words) => (
              <b key={words}>{words}</b>
            ))}
            <span className="text-xs text-muted-foreground">{budgetText(budget)}</span>
          </>
        )}
        {actions && (
          <>
            <span className="flex-1" />
            {actions}
          </>
        )}
      </div>
      {now.trials.map((trial) => (
        <section key={trial.number} className="flex flex-col gap-1.5 border-t border-line pt-2">
          <TrialBar
            trial={trial}
            runs={runsOf(now, trial.number)}
            experimentId={experimentStopping(now) ? undefined : experimentId}
          />
          {runsOf(now, trial.number).map((run) => (
            <RunGoing key={run.run_id} run={run} nowMs={nowMs} watching={now.watching} />
          ))}
        </section>
      ))}
    </div>
  );
}
