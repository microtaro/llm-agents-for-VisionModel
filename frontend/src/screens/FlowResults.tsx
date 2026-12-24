import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { signed } from "@/lib/cards";
import type { flowResults } from "@/lib/experimentFlow";
import { accountFor, scoreText, selectionSummary } from "@/lib/experimentReading";
import { go } from "@/lib/route";
import { atReport, page, type Desk } from "@/lib/workspace";
import { SelectionCaution } from "./SelectionResult";
import { metricName } from "./TrialComparison";
import { muted, panel } from "./WorkSelection";

export function flowMetric(task: string, metric: string) {
  return task === "segmentation" && metric === "map50"
    ? t("flow.mask", { metric: metricName(metric) })
    : metricName(metric);
}

export function FlowResults({
  desk: d,
  count,
  result,
}: {
  desk: Desk;
  count?: number;
  result: ReturnType<typeof flowResults>;
}) {
  const path = d.path!;
  const { card, metric, trial } = path;
  const { base, rows, counts } = result;
  const { warning, explanation, scope } = selectionSummary(d)!;
  const account = accountFor(d);
  const multiple = card.scored > 1 || (base?.card.scored ?? 0) > 1;
  const name = flowMetric(path.task, metric);
  const metricLabel = multiple ? t("path.avg", { metric: name }) : name;
  const runLabel =
    card.runs !== card.scored
      ? t("synthesis.scored", { scored: card.scored, total: card.runs })
      : t("flow.runs", { n: card.scored });
  const runTitle = (n: number, k: number) => (
    <th scope="col" className="py-2 text-right font-medium">
      {t("trial.number", { number: n })}
      {multiple && <span className={"block " + muted}>{t("flow.runs", { n: k })}</span>}
    </th>
  );
  const deltaText = (key: string, delta: number) => {
    if (delta === 0) return t("flow.same");
    if (key !== "score") return (delta > 0 ? "+" : "−") + Math.abs(delta);
    return metric === "accuracy"
      ? t("flow.points", { n: (delta > 0 ? "+" : "") + Number((100 * delta).toFixed(2)) })
      : signed(delta);
  };
  return (
    <section data-flow-results="" className={panel + " flex flex-col gap-2"}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="m-0 text-heading">{t(base ? "flow.compared" : "flow.measure")}</h3>
        <div className={"flex flex-wrap gap-x-3 " + muted}>
          {!multiple && (
            <span>
              {base && card.scored === card.runs && base.card.runs === 1
                ? t("flow.single")
                : runLabel}
            </span>
          )}
          {count != null && <span>{t("synthesis.selection", { n: count })}</span>}
        </div>
      </div>
      {rows.length > 0 && (
        <table className="w-full border-collapse text-right text-body tabular-nums">
          <thead className={muted}>
            <tr>
              <th scope="col" className="py-2 text-left font-medium">
                {t("flow.name")}
              </th>
              {base && runTitle(base.trial, base.card.scored)}
              {runTitle(trial, card.scored)}
              {base && (
                <th scope="col" className="py-2 text-right font-medium">
                  {t("flow.delta")}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ key, a, b, delta }) => {
              const display = (v: number) => (key === "score" ? scoreText(metric, v) : String(v));
              const highlight = key !== "score" && delta != null && delta !== 0;
              return (
                <tr
                  key={key}
                  data-flow-measure={key}
                  className={
                    "border-t border-line " + (highlight ? "bg-selected text-selected-ink" : "")
                  }
                >
                  <th scope="row" className="py-2 text-left font-medium">
                    {key === "score" ? metricLabel : t(`path.${key}`)}
                  </th>
                  {base && <td className="px-1">{a == null ? "—" : display(a)}</td>}
                  <td className="px-1 font-semibold">{display(b)}</td>
                  {base && (
                    <td className={highlight ? "font-semibold" : ""}>
                      {delta == null ? "—" : deltaText(key, delta)}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {counts && base && base.measured?.count_score !== path.measured?.count_score && (
        <span className={muted}>{t("flow.separate")}</span>
      )}
      {multiple && counts && !scope && (
        <span className={muted}>
          {t("desk.countSeeds", {
            seeds: [base?.measured, path.measured]
              .flatMap((run) => (run ? [d.route.seed ?? run.seed] : []))
              .join(" → "),
          })}
        </span>
      )}
      {(explanation || warning || account || card.scored !== card.runs) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2 text-body leading-relaxed">
          {explanation && (
            <span data-measure-state={explanation}>
              {name} · {t(`map.outcome.${explanation}`)}{" "}
              {base && t("summary.samples", { base: base.card.scored, trial: card.scored })}
            </span>
          )}
          {warning && <SelectionCaution desk={d} />}
          {card.scored !== card.runs && (
            <Button
              variant="link"
              onClick={() => go(page(d.route.experimentId, "results", { trial }), "visit")}
            >
              {t("desk.records")}
            </Button>
          )}
          {account && (
            <Button
              variant="link"
              className="ml-auto"
              onClick={() => go(atReport(d.route.experimentId, "report", account.number), "visit")}
            >
              {t("synthesis.viewReport", { n: account.number })} ↗
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
