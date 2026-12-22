import type { CurveSeries, ObjectSet, TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { useApi } from "@/lib/useApi";
import { errorText } from "@/lib/errorText";
import { go, showPath, whereQuery } from "@/lib/route";
import { selectionRoute } from "@/lib/imageChanges";
import { learningWhere, type LearningFigure, type Cursor } from "@/lib/proposalReview";
import { LearningChart } from "./LearningChart";
import { NextIdeas } from "./ProposalReview";

import type { Desk } from "@/lib/workspace";

export function useTrialTrace(d: Desk, enabled = true) {
  const run = d.path?.measured;
  const where = learningWhere(d.trial!, undefined, undefined, undefined, d.route.seed);
  const read = useApi<ObjectSet<LearningFigure & { missing?: string }>>(
    !enabled || run?.untrained
      ? null
      : `/v1/experiments/${d.route.experimentId}/objects/figure?` +
          new URLSearchParams(whereQuery(where)),
    run && d.path?.card.scored === d.path?.card.runs ? "saved" : 0,
  );
  const figure = read.previous ? null : read.data?.items[0];
  const source = figure?.observation?.sources.find((row) => row.trial === d.trial);
  return { read, figure, source };
}

export function figureAt(
  experimentId: string,
  where: ReturnType<typeof learningWhere> | { name: "trials_curve" },
  replace = false,
) {
  go(
    { screen: "objects", experimentId, type: "figure", where, id: null, title: "" },
    replace ? "select" : "visit",
  );
}

export function TrialLearning({
  experimentId,
  figure,
  compact = false,
  onSeed,
  archived = false,
}: {
  experimentId: string;
  figure: LearningFigure;
  compact?: boolean;
  onSeed?: (value: number | null) => void;
  archived?: boolean;
}) {
  const { trial, against, choices, observation, by_seed: runs, seed } = figure;
  const selected = useApi<ObjectSet<TrialPath>>(
    !archived && !compact
      ? `/v1/experiments/${experimentId}/objects/trial_path?trial=${trial}`
      : null,
  );
  const path = selected.previous ? null : selected.data?.items[0];
  const relativeTo = figure.seed_order?.length === 2 ? figure.seed_order[0] : undefined;
  const navigate = (series?: CurveSeries, focus?: Cursor, other = against) =>
    figureAt(
      experimentId,
      learningWhere(trial, other, series, focus, seed, other === against ? relativeTo : undefined),
      !compact,
    );
  const cursor = observation.point
    ? { ...observation.point, from_step: observation.from_point?.step }
    : undefined;
  const chooseSeed = (value: number | null) =>
    onSeed
      ? onSeed(value)
      : figureAt(
          experimentId,
          learningWhere(trial, against, observation.series ?? undefined, cursor, value, relativeTo),
          !compact,
        );
  return (
    <div data-live-curve={trial} className="flex min-w-0 flex-col gap-2">
      {!compact && !archived && (
        <div className="flex flex-wrap items-center gap-2 text-small">
          <Button variant="link" onClick={() => showPath(experimentId, trial)}>
            {t("learn.openResult", { trial })}
          </Button>
          {choices.length > 1 && (
            <label className="flex items-center gap-2 text-xs">
              {t("learn.with")}
              <select
                data-curve-control="compare"
                className="rounded border border-line bg-surface p-1 text-small"
                value={against ?? ""}
                onChange={(e) =>
                  navigate(
                    observation.series ?? undefined,
                    cursor,
                    e.target.value ? Number(e.target.value) : null,
                  )
                }
              >
                <option value="">{t("learn.alone")}</option>
                {choices
                  .filter((n) => n !== trial)
                  .map((n) => (
                    <option key={n} value={n}>
                      {t("trial.number", { number: n })}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {figure.target != null && <b>{t("review.goalScore", { value: figure.target })}</b>}
          <Button
            variant="link"
            className="ml-auto text-xs"
            onClick={() => figureAt(experimentId, { name: "trials_curve" })}
          >
            {t("learn.fullLoss")}
          </Button>
        </div>
      )}
      {!archived && runs && (runs.length > 1 || seed != null) && (
        <div
          className="flex flex-wrap items-stretch gap-1.5 text-xs tabular-nums"
          data-seed-choices=""
        >
          <span className="self-center text-muted-foreground">
            {against == null
              ? t("learn.finalScore")
              : t("learn.seedChange", {
                  against: figure.seed_order?.[0] ?? against,
                  trial: figure.seed_order?.[1] ?? trial,
                })}
          </span>
          <button
            type="button"
            className="cursor-pointer rounded-md border border-line px-2 py-1 hover:border-action aria-pressed:border-action aria-pressed:bg-selected"
            aria-pressed={seed == null}
            onClick={() => chooseSeed(null)}
          >
            {t("learn.winners")}
          </button>
          {runs.map((row) => {
            const value = against == null ? row.score : row.difference;
            return (
              <button
                key={row.seed}
                type="button"
                data-seed={row.seed}
                className="flex cursor-pointer items-center gap-2 rounded-md border border-line px-2 py-1 hover:border-action disabled:cursor-default disabled:opacity-60 aria-pressed:border-action aria-pressed:bg-selected"
                aria-pressed={seed === row.seed}
                disabled={value == null}
                onClick={() => chooseSeed(row.seed)}
              >
                <span>{t("learn.seed", { seed: row.seed })}</span>
                <b
                  className={
                    row.difference == null || value === 0
                      ? ""
                      : row.difference > 0
                        ? "text-annotated-ink"
                        : "text-failed"
                  }
                >
                  {value == null
                    ? t("learn.missing")
                    : (row.difference != null && value > 0 ? "+" : "") + value.toFixed(4)}
                </b>
              </button>
            );
          })}
          {seed != null && path && path.task !== "features" && figure.seed_order?.length === 2 && (
            <Button
              size="small"
              variant="link"
              data-compare-images={seed}
              onClick={() =>
                go(
                  selectionRoute(
                    experimentId,
                    { trial: figure.seed_order![1], against: figure.seed_order![0], seed },
                    "all",
                  ),
                )
              }
            >
              {t("change.open")}
            </Button>
          )}
        </div>
      )}
      <LearningChart
        review={observation}
        choose={archived ? undefined : navigate}
        heading={t("learn.measured")}
        compact={compact}
        magnify={!archived && !compact}
      />
      {observation.series === "val_select" &&
        observation.sources.map((source) => {
          const counts = source.selection_counts;
          if (!counts?.length) return null;
          return (
            <details key={source.trial} className="min-w-0" data-checkpoint-counts={source.trial}>
              <summary className="cursor-pointer py-2 text-body font-medium text-action">
                {t("synthesis.countSeries")} · {t("trial.number", { number: source.trial })}
                {source.seed != null && " · " + t("learn.seed", { seed: source.seed })}
              </summary>
              <div className="max-h-72 overflow-auto">
                <table className="w-full border-collapse text-right text-body tabular-nums">
                  <thead className="sticky top-0 bg-surface text-small">
                    <tr>
                      <th className="px-3 py-2 text-left">{t("synthesis.checkpoint")}</th>
                      <th className="px-3">{t("synthesis.found")}</th>
                      <th className="px-3">{t("path.missed")}</th>
                      <th className="px-3">{t("path.extra")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {counts.map(({ step, found, missed, extra }) => (
                      <tr className="border-t border-line" key={step}>
                        <th scope="row" className="px-3 py-1 text-left">
                          {archived ? (
                            step
                          ) : (
                            <Button
                              variant="link"
                              data-select-step={step}
                              onClick={() =>
                                navigate("val_select", {
                                  trial: source.trial,
                                  step,
                                  call: source.call,
                                })
                              }
                            >
                              {step} ↗
                            </Button>
                          )}
                        </th>
                        <td className="px-3">{found}</td>
                        <td className={"px-3 " + (missed ? "font-semibold text-failed" : "")}>
                          {missed}
                        </td>
                        <td className="px-3">{extra}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          );
        })}
      {compact && (
        <Button
          variant="link"
          className="self-end text-xs"
          onClick={() => navigate(observation.series ?? undefined)}
        >
          {t("learn.open")}
        </Button>
      )}
      {selected.error && (
        <span role="alert" className="text-small text-failed">
          {errorText(selected.error)}
        </span>
      )}
      {path && (
        <NextIdeas
          experimentId={experimentId}
          path={path}
          linked={observation.linked?.map((l) => l.write)}
          reopen={observation.reopen}
        />
      )}
    </div>
  );
}

export function LearningPreview({
  experimentId,
  trial,
  against,
  seed,
}: {
  experimentId: string;
  trial: number;
  against?: number;
  seed?: number | null;
}) {
  const where = new URLSearchParams(
    whereQuery(learningWhere(trial, against, undefined, undefined, seed, against)),
  );
  const result = useApi<ObjectSet<LearningFigure & { missing?: string }>>(
    `/v1/experiments/${experimentId}/objects/figure?${where}`,
  );
  const figure = result.previous ? null : result.data?.items[0];
  if (result.error)
    return <span className="text-small text-failed">{errorText(result.error)}</span>;
  if (!figure)
    return (
      <div className="flex items-center justify-center text-xs text-muted-foreground" role="status">
        {t("learn.loading")}
      </div>
    );
  if (figure.missing)
    return <span className="text-xs text-muted-foreground">{t(`missing.${figure.missing}`)}</span>;
  return <TrialLearning experimentId={experimentId} figure={figure} compact />;
}
