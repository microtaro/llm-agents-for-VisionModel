import { usePlanHistory } from "@/lib/planVersions";
import { Retry } from "@/components/Retry";
import { ReadingSection } from "./ReadingSection";
import { reportedTrials, selectionSummary } from "@/lib/experimentReading";
import { ResultBrief } from "./ResultBrief";
import { SelectionCurve, SelectionResult } from "./SelectionResult";
import { ArrowUpRight, Images } from "lucide-react";
import type { Plan } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t, when } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { metricName } from "./TrialComparison";
import { go, routeForShown } from "@/lib/route";
import { planValueText } from "@/lib/talk";
import { useApi } from "@/lib/useApi";
import {
  experimentPage,
  galleryPage,
  inspectRow,
  isBoxes,
  page,
  useGallery,
  type Desk,
} from "@/lib/workspace";
import {
  ExtraGroups,
  TrialExamples,
  ImageCounts,
  outcomeTitle,
  muted,
  panel,
  ReadMessage,
  ReportPicker,
} from "./WorkSelection";

function ImageSummary({ desk: d }: { desk: Desk }) {
  const { data, error } = useGallery(d);
  if (!data || data.missing) return <ReadMessage desk={d} data={data} error={error} />;
  return (
    <section className={panel + " flex flex-col gap-2.5"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-heading">
          {t("desk.images")} · {t("common.images", { count: data.total })}
        </h3>
        <Button variant="link" onClick={() => go(galleryPage(d))}>
          <Images className="size-4" />
          {t("desk.galleryOpen")}
        </Button>
      </div>
      {!!d.against && <ImageCounts desk={d} data={data} />}
      <TrialExamples desk={d} data={data} />
      <small className={muted}>{t("desk.seedPair", { seeds: data.seeds.join(" → ") })}</small>
    </section>
  );
}

function Outcome({ desk: d, agreement }: { desk: Desk; agreement?: Plan["content"] }) {
  const { version } = usePlanHistory();
  const report = d.report!,
    path = d.path;
  const details = useGallery(
    d,
    path?.measured && d.base?.measured && isBoxes(path) ? { view: "evidence" } : null,
  );
  const extra = details.data?.groups;
  const target = agreement?.target;
  const best = d.paths.find((p) => p.trial === report.best);
  const value = best?.card.mean;
  const interval = path?.card.base === d.against ? path?.card.interval95 : null;
  return (
    <section className={panel + " flex flex-col gap-2.5"}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="m-0 text-heading">{t("desk.agreement")}</h3>
        <Button
          variant="link"
          onClick={() =>
            go({
              screen: "objects",
              experimentId: d.route.experimentId,
              type: "plan",
              where: {},
              id: String(report.plan_id),
              title: t("versions.plan", { id: version(report.plan_id) }),
            })
          }
        >
          {t("versions.plan", { id: version(report.plan_id) })}
          <ArrowUpRight className="size-4" />
        </Button>
      </div>
      {agreement?.goal && (
        <p className="m-0 text-body [overflow-wrap:anywhere]">{agreement.goal}</p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
        {best && value != null ? (
          <button
            type="button"
            className="cursor-pointer text-left font-semibold text-action hover:underline"
            data-best={best.trial}
            onClick={() =>
              go(
                page(d.route.experimentId, "experiment", {
                  trial: best.trial,
                  report: report.number,
                }),
              )
            }
          >
            {t("desk.best", {
              n: best.trial,
              metric: metricName(best.metric),
              value: value.toFixed(4),
            })}{" "}
            ↗
          </button>
        ) : (
          <span className={muted}>{t("desk.noEligible")}</span>
        )}
        {target != null && (
          <b>
            {t("desk.target", { target })}{" "}
            {value == null
              ? ""
              : value >= target
                ? t("desk.reached")
                : t("desk.left", { value: (target - value).toFixed(4) })}
          </b>
        )}
      </div>
      {interval && (
        <div className="text-small tabular-nums">
          <b>{t("desk.interval", { metric: metricName(path!.metric) })}</b> {interval[0]} –{" "}
          {interval[1]}
          {interval[0] <= 0 && interval[1] >= 0 && (
            <p className={"m-0 mt-1 " + muted}>{t("desk.uncertain")}</p>
          )}
        </div>
      )}
      {details.error && (
        <p role="alert" className="m-0 text-failed">
          {errorText(details.error)} <Retry />
        </p>
      )}
      {extra && Object.values(extra).some((items) => items.length) && (
        <ExtraGroups desk={d} groups={extra} />
      )}
    </section>
  );
}

export function ReportView({ desk: d }: { desk: Desk }) {
  const { version } = usePlanHistory();
  const { route, report, trial, path } = d;
  const id = route.experimentId;
  const plan = useApi<Plan>(
    report ? `/v1/experiments/${id}/objects/plan/${report.plan_id}` : null,
    "saved",
  );
  const agreement = plan.previous ? undefined : plan.data?.content;
  const goal = agreement?.goal;
  if (!report)
    return (
      <div className={panel}>
        <p>{t("desk.emptyReport")}</p>
        <Button onClick={() => go(page(id, "experiment"))}>{t("desk.openExp")}</Button>
      </div>
    );
  const shown = report.shown;
  const rows = d.paths.filter((p) => report.available.includes(p.trial));
  const hasCounts = rows.some((p) => p.measured?.counts);
  const maxCount = Math.max(
    1,
    ...rows.flatMap((p) => [p.measured?.counts?.missed ?? 0, p.measured?.counts?.extra ?? 0]),
  );
  const change = path?.proposal?.title;

  const reading = report.reading;
  const citedRows = reportedTrials(d);
  const multiple = citedRows.some((row) => row.trial !== d.trial && row.trial !== d.against);
  const outcome = report.title || (!multiple && outcomeTitle(d));

  const context = (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <ReportPicker desk={d} />
      <button
        type="button"
        data-report-plan={report.plan_id}
        className="inline-flex min-h-11 cursor-pointer pointer-coarse:min-h-[44px] items-center gap-1.5 text-small text-action hover:underline"
        onClick={() =>
          go(
            {
              screen: "objects",
              experimentId: id,
              type: "plan",
              where: {},
              id: String(report.plan_id),
              title: t("versions.plan", { id: version(report.plan_id) }),
            },
            "visit",
          )
        }
      >
        {t("trailRead.reportPlan", { id: version(report.plan_id) })}
        {agreement?.budget && " · " + planValueText("budget", agreement.budget)}
        <ArrowUpRight className="size-4 shrink-0" aria-hidden />
      </button>
      <span className={muted}>
        {when(report.at)} · {t(report.title ? "desk.byAgent" : "desk.fromHistory")}
      </span>
    </div>
  );
  return (
    <div
      data-report={report.number}
      data-open-report={report.number}
      className="flex min-w-0 flex-col gap-2 [overflow-wrap:anywhere]"
    >
      {context}
      {plan.error && (
        <p className="text-failed" role="alert">
          {errorText(plan.error)} <Retry />
        </p>
      )}
      <ResultBrief
        desk={d}
        headline={outcome || change || shown?.title || path?.card.aim || t("desk.state")}
        question={reading?.question || goal}
        target={agreement?.target}
        action={
          path && (
            <Button
              variant="link"
              className="pointer-coarse:min-h-[44px]"
              data-open-trial={trial}
              onClick={() => go(experimentPage(d, "overview"), "visit")}
            >
              {t("depth.trialAction", { n: path.trial })}
              <ArrowUpRight className="size-4" aria-hidden />
            </Button>
          )
        }
      />
      {reading && (
        <ReadingSection title={t("report.interpretation")}>
          {path && !multiple && (
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <b>{t("synthesis.change")}</b>
              <span className="min-w-0 flex-1 basis-48">{change || path.card.aim}</span>
              <Button
                variant="link"
                className="pointer-coarse:min-h-[44px]"
                onClick={() => go(experimentPage(d, "reason"))}
              >
                {t("desk.area.reason")} <ArrowUpRight className="size-4" />
              </Button>
            </div>
          )}
          <p className="m-0 max-w-[64em] whitespace-pre-wrap leading-relaxed">{reading.finding}</p>
          {reading.limit && !multiple && selectionSummary(d)?.warning && (
            <div>
              <b className="mr-2">{t("synthesis.scope")}</b>
              {reading.limit}
            </div>
          )}
          {reading.next && (
            <div>
              <b className="mr-2">{t("synthesis.next")}</b>
              {reading.next}
            </div>
          )}
        </ReadingSection>
      )}
      {!!rows.length && (
        <ReadingSection title={t("desk.asOf") + " (" + rows.length + ")"}>
          <div data-report-trials="">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className={muted}>{t("desk.scoreBasis")}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-body whitespace-nowrap tabular-nums">
                <thead className={muted}>
                  <tr>
                    <th className="px-2 py-1.5">{t("desk.change")}</th>
                    {hasCounts && (
                      <>
                        <th className="px-2 text-right">{t("path.missed")}</th>
                        <th className="px-2 text-right">{t("path.extra")}</th>
                      </>
                    )}
                    <th className="px-2 text-right">{metricName(rows[0].metric)}</th>
                    <th className="px-2 text-right">{t("path.latency")}</th>
                    <th className="px-2 text-right">{t("desk.runs")}</th>
                    <th className="pl-4">{t("desk.inspect")}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const check = inspectRow(d, p);
                    return (
                      <tr
                        key={p.trial}
                        className={
                          "border-t border-line " +
                          (p.trial === trial
                            ? "bg-selected font-semibold"
                            : report.trials.includes(p.trial)
                              ? "bg-surface"
                              : "")
                        }
                      >
                        <td className="px-2 py-2">
                          <div className="grid min-w-64 grid-cols-[8rem_1fr] items-baseline gap-2">
                            <span className="tabular-nums">
                              {p.card.base
                                ? t("desk.pair", { a: p.card.base, b: p.trial })
                                : t("trial.number", { number: p.trial })}
                            </span>
                            <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">
                              {p.proposal?.title || p.card.aim || p.model}
                            </span>
                          </div>
                        </td>
                        {hasCounts &&
                          (["missed", "extra"] as const).map((key) => {
                            const count = p.measured?.counts?.[key];
                            return (
                              <td key={key} className="px-2 text-right">
                                {count == null ? (
                                  "—"
                                ) : (
                                  <span className="flex items-center justify-end gap-2">
                                    <span
                                      aria-hidden
                                      className="hidden w-14 rounded bg-line @min-[59rem]:block"
                                    >
                                      <span
                                        className={
                                          "block h-1.5 rounded " +
                                          (key === "missed"
                                            ? "bg-[var(--chart-4)]"
                                            : "bg-[var(--chart-2)]")
                                        }
                                        style={{ width: (count / maxCount) * 100 + "%" }}
                                      />
                                    </span>
                                    <span className="min-w-6">{count}</span>
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        <td className="px-2 text-right">
                          {p.card.mean?.toFixed(4) ?? t("desk.nMissing")}
                        </td>
                        <td className="px-2 text-right">{p.card.usage?.latency_ms ?? "—"}</td>
                        <td className="px-2 text-right">
                          {p.card.scored}/{p.card.runs}
                        </td>
                        <td className="pl-4">
                          <button
                            type="button"
                            className="cursor-pointer text-action hover:underline"
                            data-check-row={p.trial}
                            onClick={() => go(check)}
                          >
                            {check.area ? t(`desk.area.${check.area}`) : t("desk.records")} ↗
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </ReadingSection>
      )}
      <ReadingSection title={t("synthesis.original")} lazy>
        <Outcome desk={d} agreement={agreement} />
      </ReadingSection>
      {trial ? (
        <ReadingSection title={t("report.measurements")} lazy>
          <SelectionResult desk={d} target={agreement?.target} />
          {path?.measured && <SelectionCurve desk={d} />}
          <ImageSummary desk={d} />
        </ReadingSection>
      ) : (
        <p className={muted}>{t("desk.noSubject")}</p>
      )}
      {(report.message || shown) && (
        <ReadingSection title={t(shown ? "desk.response" : "desk.answer")}>
          {report.message && (
            <p
              data-answer=""
              className="m-0 max-w-[65em] whitespace-pre-wrap text-body leading-relaxed"
            >
              {report.message}
            </p>
          )}
          {shown && (
            <Button
              variant="link"
              className="mt-1 min-w-0 text-left whitespace-normal"
              onClick={() => go(routeForShown(id, shown), "visit")}
            >
              {shown.title || t(`object.${shown.type}`)}{" "}
              <ArrowUpRight className="size-4 shrink-0" />
            </Button>
          )}
        </ReadingSection>
      )}
    </div>
  );
}
