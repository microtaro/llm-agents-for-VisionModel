import { ArrowUpRight, ChevronRight, Images } from "lucide-react";
import type { TrialPath } from "@/api/types";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import {
  accountFor,
  scoreText,
  examplePhotos,
  reportedTrials,
  selectionSummary,
} from "@/lib/experimentReading";
import { go } from "@/lib/route";
import {
  experimentPage,
  galleryPage,
  page,
  useGallery,
  type Desk,
  type Gallery,
} from "@/lib/workspace";
import { metricName } from "./TrialComparison";
import { SelectionCurve, SelectionCaution, SelectionResult } from "./SelectionResult";
import { muted, panel } from "./WorkSelection";

export function ComparedTrials({ desk: d, rows }: { desk: Desk; rows: TrialPath[] }) {
  const ceiling = Math.max(1, ...rows.map((p) => p.card.mean ?? 0));
  const classes = rows.some((p) => p.measured?.predictions);
  const shared = rows.every((p) => p.metric === rows[0].metric);
  return (
    <section data-cited-scores="" className={panel + " flex flex-col gap-1 tabular-nums"}>
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
        <h3 className="m-0 text-heading">{t("depth.compared")}</h3>
        {shared && (
          <span className={muted}>
            {t("desk.select")} · {t("path.avg", { metric: metricName(rows[0].metric) })} ·{" "}
            {t("desk.runs")}
          </span>
        )}
      </div>
      {rows.map((p) => {
        const score = p.card.mean;
        const predictions = p.measured?.predictions;
        return (
          <button
            key={p.trial}
            data-score-trial={p.trial}
            onClick={() =>
              go(
                page(d.route.experimentId, "experiment", {
                  trial: p.trial,
                  report: d.report?.number,
                }),
                "visit",
              )
            }
            className="flex min-h-10 w-full cursor-pointer items-center gap-3 rounded-md border-0 px-1.5 text-left text-body hover:bg-hover"
          >
            <span className="min-w-12 shrink-0 text-action">
              {t("trial.number", { number: p.trial })}
            </span>
            {score == null ? (
              <span className={muted + " flex-1"}>{t(`map.outcome.${p.card.outcome}`)}</span>
            ) : (
              <>
                {shared ? (
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-line" aria-hidden>
                    <span
                      className="block h-full rounded-full bg-action"
                      style={{ width: Math.max(0, (100 * score) / ceiling) + "%" }}
                    />
                  </span>
                ) : (
                  <span className="flex-1">{metricName(p.metric)}</span>
                )}
                <b className="min-w-14 text-right">{scoreText(p.metric, score)}</b>
              </>
            )}
            {classes && (
              <span className="flex w-[30%] flex-col items-end text-right text-small [overflow-wrap:anywhere]">
                {predictions && (
                  <>
                    {predictions.only ? (
                      <b className="rounded bg-draft px-1.5">
                        {t("depth.oneClass", { n: predictions.total, name: predictions.only })}
                      </b>
                    ) : (
                      <span>{t("depth.nClasses", { n: predictions.classes })}</span>
                    )}
                    {p.card.scored > 1 && (
                      <span className={muted}>
                        {p.measured!.same_output_summary
                          ? t("depth.allSeeds", { n: p.card.scored })
                          : t("depth.run", { n: p.measured!.seed })}
                      </span>
                    )}
                  </>
                )}
              </span>
            )}
            <span className={muted} title={t("desk.runs")}>
              {p.card.scored}/{p.card.runs}
            </span>
            <ChevronRight className="size-4 text-action" aria-hidden />
          </button>
        );
      })}
    </section>
  );
}

function Photos({ desk: d, data }: { desk: Desk; data: Gallery }) {
  const photos = examplePhotos(d, data);
  if (!photos.length) return null;
  return (
    <section className="min-w-0" data-brief-images="">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4">
        <h3 className="m-0 flex items-center gap-2 text-heading">
          <Images className="size-4" aria-hidden />
          {t("depth.examples", { n: data.total })}
        </h3>
        <button
          className="inline-flex min-h-10 cursor-pointer items-center gap-1 text-body font-semibold text-action hover:underline"
          onClick={() => go(galleryPage(d), "visit")}
        >
          {t("depth.showAll")}
          <ArrowUpRight className="size-4" aria-hidden />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {photos.map(({ row, cited, expected }) => (
          <button
            key={row.sha}
            type="button"
            data-brief-photo={row.sha}
            className="group min-w-0 cursor-pointer overflow-hidden rounded-lg border border-line bg-sheet text-left hover:border-action"
            onClick={() => go(experimentPage(d, "output", row.sha), "visit")}
          >
            <img
              className="h-28 w-full bg-backdrop object-contain @min-[44rem]:h-32"
              alt={row.name}
              src={`/v1/experiments/${d.route.experimentId}/images/${row.sha}?width=480`}
            />
            <span className="flex min-h-10 flex-wrap items-center justify-between gap-x-1 px-2.5 py-1 text-small tabular-nums">
              <b className="whitespace-nowrap">
                {t("desk.nErrors", {
                  value: (row.before == null ? "" : row.before + " → ") + row.after,
                })}
              </b>
              <span className="flex items-center gap-1 text-action">
                {cited ? t("depth.cited") : expected ? t("depth.expectation") : ""}
                <ArrowUpRight className="size-4" aria-hidden />
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function ResultBrief({
  desk: d,
  headline,
  question,
  target,
  action,
}: {
  desk: Desk;
  headline: string;
  question?: string | null;
  target?: number | null;
  action?: React.ReactNode;
}) {
  const report = d.route.tab === "report";
  const rows = report ? reportedTrials(d) : [];
  const multiple = rows.some((p) => p.trial !== d.trial && p.trial !== d.against);
  const { data, error } = useGallery(d, d.path?.measured && !multiple ? {} : null);
  const summary = selectionSummary(d);
  const measured = d.path?.measured;
  const account = accountFor(d);
  const limit = account?.reading?.limit;
  const alertTitle = !multiple && !account?.title && !!summary?.warning;
  return (
    <div data-brief="" className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
      <section className="rounded-xl border border-line bg-sheet px-4 py-4 @min-[42rem]:px-5">
        {question && question !== headline && (
          <p className="m-0 mb-1.5 text-body text-muted-foreground">{question}</p>
        )}
        <h2 className="m-0 max-w-[44em] text-[1.44rem] leading-snug" data-answer-title="">
          {alertTitle ? <SelectionCaution desk={d} brief /> : headline}
        </h2>
        {d.path && !multiple && (
          <div className="mt-4 border-t border-line pt-3">
            <SelectionResult
              desk={d}
              count={data?.total}
              target={target}
              brief
              warningInTitle={alertTitle}
            />
          </div>
        )}
        {(multiple || !summary?.warning) && limit && (
          <p className="mb-0 mt-2 border-l-2 border-action pl-2.5 text-body leading-relaxed">
            {limit}
          </p>
        )}
        {report && !!d.report?.reasons.length && (
          <div className="mt-2 text-small text-muted-foreground">
            {d.report.reasons.map((k) => t(`going.code.${k}`)).join(" · ")}
          </div>
        )}
        {!multiple && action && <div className="mt-1 flex justify-end">{action}</div>}
      </section>
      {multiple ? (
        <ComparedTrials desk={d} rows={rows} />
      ) : (
        <>
          {measured && <SelectionCurve desk={d} brief />}
          {error ? (
            <p className="text-failed" role="alert">
              {errorText(error)}
            </p>
          ) : data && !data.missing ? (
            <Photos desk={d} data={data} />
          ) : null}
        </>
      )}
    </div>
  );
}
