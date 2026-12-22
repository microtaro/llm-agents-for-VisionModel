import { ArrowRight, ChevronRight } from "lucide-react";
import type { Experiment, LibraryTrial, SnapshotCard } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t, when } from "@/i18n";
import { scoreText } from "@/lib/experimentReading";
import { calledName, libraryFocus } from "@/lib/library";
import { go } from "@/lib/route";
import { page } from "@/lib/workspace";
import { ExperimentDatasetLink } from "./DatasetLink";
import { LibraryImages } from "./LibraryImages";

export const cardGrid =
  "m-0 grid list-none grid-cols-1 @min-[604px]/library:grid-cols-2 @min-[990px]/library:grid-cols-3 gap-4 p-0";
const stepStyle =
  "flex min-h-14 min-w-0 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md px-0.5 py-1 text-center hover:bg-hover focus-visible:bg-hover";

export function resultText(metric: string, trial: LibraryTrial) {
  if (trial.mean !== null) return scoreText(metric, trial.mean);
  return t(trial.other_scoring ? "library.activity.other" : "library.activity.scoreMissing");
}

export function TrialScores({
  experiment,
  trials,
  model = false,
}: {
  experiment: Experiment;
  trials: LibraryTrial[];
  model?: boolean;
}) {
  const { metric } = experiment.scoring.values;
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap justify-between gap-1 text-small text-muted-foreground">
        <span>{t("library.activity.change")}</span>
        <span>{t(`figure.axis.${metric}`)}</span>
      </div>
      {trials.map((trial) => (
        <button
          key={trial.number}
          type="button"
          data-model-use={model ? trial.number : undefined}
          className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-1.5 text-body tabular-nums hover:bg-hover"
          onClick={() =>
            go(
              page(experiment.id, "experiment", {
                trial: trial.number,
                area: model ? "structure" : "overview",
              }),
            )
          }
        >
          <span className="flex flex-col items-start">
            {t("trial.number", { number: trial.number })}
            {trial.runs > 1 && trial.scored > 0 && (
              <span className="text-xs text-muted-foreground">
                {t("library.activity.runs", { n: trial.scored, total: trial.runs })}
              </span>
            )}
          </span>
          {trial.mean !== null ? (
            <span aria-hidden className="h-2 min-w-4 flex-1 overflow-hidden rounded-sm bg-line">
              <span className="block h-full bg-action" style={{ width: trial.mean * 100 + "%" }} />
            </span>
          ) : (
            <span className="flex-1" />
          )}
          <span className="min-w-16 text-right font-semibold">{resultText(metric, trial)}</span>
          {model && <span className="text-small text-action">{t("library.models.structure")}</span>}
          <ChevronRight className="size-4 shrink-0 text-action" aria-hidden />
        </button>
      ))}
    </div>
  );
}

export function ExperimentCard({
  experiment,
  from,
  chosen,
  data,
  trials,
}: {
  experiment: Experiment;
  from?: Experiment;
  chosen: boolean;
  data?: SnapshotCard;
  trials?: LibraryTrial[];
}) {
  const { id, snapshot_id, scoring, number, name } = experiment;
  const { task, metric } = scoring.values;
  const { latest, model } = libraryFocus(experiment, trials ?? []);
  const open = () =>
    go(
      latest
        ? page(id, "experiment", { trial: latest.number, area: "overview" })
        : page(id, "purpose"),
    );
  return (
    <li
      className={
        "flex min-w-0 flex-col gap-2 self-start rounded-lg border bg-surface p-3 " +
        (chosen ? "border-action ring-1 ring-action" : "border-line")
      }
      data-experiment-card={number}
    >
      <div className="flex min-h-20 min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={open}
          className="group flex min-w-0 flex-1 cursor-pointer flex-col gap-1.5 self-stretch rounded-md text-left"
        >
          <span className="flex w-full flex-wrap items-center gap-2 text-small">
            <span className="font-semibold text-muted-foreground">#{number}</span>
            <span className="rounded bg-selected px-2 py-0.5 text-selected-ink">
              {t(`library.short.${task}`)}
            </span>
            <span className="text-muted-foreground">
              {trials
                ? latest
                  ? t("library.models.latest", { number: latest.number })
                  : t("library.activity.empty")
                : "…"}
            </span>
          </span>
          <span
            className="line-clamp-2 text-lead font-semibold leading-6 [overflow-wrap:anywhere] group-hover:text-action"
            title={name}
          >
            {name}
          </span>
        </button>
        <ExperimentDatasetLink snapshotId={snapshot_id} snapshot={data} />
      </div>
      <LibraryImages id={snapshot_id} />
      <div
        data-library-flow=""
        className="grid grid-cols-[1.55fr_auto_1.10fr] items-center gap-0.5 text-body"
      >
        <button
          type="button"
          className={stepStyle}
          onClick={() =>
            go(
              latest
                ? page(id, "experiment", { trial: latest.number, area: "structure" })
                : page(id, "purpose"),
            )
          }
        >
          <span className="text-small text-muted-foreground">
            {t(!trials || latest ? "library.activity.model" : "library.activity.candidate")}
          </span>
          <b className="max-w-full text-action leading-5 [overflow-wrap:anywhere]">
            {trials ? model : "…"}
          </b>
        </button>
        <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
        <button
          type="button"
          className={stepStyle}
          onClick={open}
          title={
            latest?.mean != null
              ? t("library.activity.measured", {
                  number: latest.number,
                  scored: latest.scored,
                  runs: latest.runs,
                })
              : undefined
          }
        >
          <span className="max-w-full text-small text-muted-foreground [overflow-wrap:anywhere]">
            {t(`figure.axis.${metric}`)}
          </span>
          <b className="text-action tabular-nums">
            {!trials ? "…" : latest ? resultText(metric, latest) : t("library.activity.empty")}
          </b>
        </button>
      </div>
      <details className="border-t border-line">
        <summary className="cursor-pointer pt-2 pb-0.5 text-small text-muted-foreground hover:text-action pointer-coarse:min-h-[36px]">
          {t("library.activity.details")}
        </summary>
        <div className="mt-2 flex flex-col gap-2 text-body [overflow-wrap:anywhere]">
          <div>{experiment.plan.goal || t("experiment.noGoal")}</div>
          {from && (
            <Button
              variant="link"
              className="h-auto justify-start whitespace-normal text-left"
              onClick={() => go(page(from.id, "purpose"))}
            >
              {t("experiment.variationOf", { name: calledName(from) })}
            </Button>
          )}
          <div className="flex flex-wrap justify-between gap-2 text-small text-muted-foreground">
            <span>{t("experiment.snapshot", { id: snapshot_id })}</span>
            {when(experiment.created_at)}
          </div>
          {!!trials?.length && <TrialScores experiment={experiment} trials={trials} />}
          <div className="flex flex-wrap gap-2">
            {(["purpose", "report", "history", "gallery"] as const).map((tab) => (
              <Button size="small" key={tab} className="min-h-10" onClick={() => go(page(id, tab))}>
                {t(`tab.${tab}`)}
              </Button>
            ))}
          </div>
        </div>
      </details>
    </li>
  );
}
