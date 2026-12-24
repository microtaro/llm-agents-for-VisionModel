// Explicit thresholds, distinct from an estimate, statistical significance or a decision.
import { ChartLine, Check, X } from "lucide-react";
import type { Condition, ConditionResult } from "@/api/types";
import { go } from "@/lib/route";
import { signed } from "@/lib/cards";
import { learningWhere } from "@/lib/proposalReview";
import { t } from "@/i18n";
import { metricName } from "./TrialComparison";

const sign = { gt: ">", ge: "≥", lt: "<", le: "≤", eq: "=" };
function amount(rule: Condition, value: number | null) {
  if (value == null) return "—";
  return rule.measure === "score" || rule.measure === "paired_gain"
    ? value.toFixed(4)
    : String(value);
}
function threshold(rule: Condition) {
  if (rule.repeat_trial != null) {
    const repeat = t("condition.repeat", { trial: rule.repeat_trial });
    return (
      sign[rule.op] +
      " " +
      (rule.value ? t("condition.larger", { repeat, value: amount(rule, rule.value) }) : repeat)
    );
  }
  return sign[rule.op] + " " + amount(rule, rule.value);
}

export function ConditionsBrief({ checks }: { checks: Condition[] }) {
  return (
    <div className="col-span-2 flex flex-wrap gap-1 text-xs tabular-nums">
      {checks.map((c) => (
        <span key={c.measure} className="rounded border border-line bg-surface px-1.5 py-0.5">
          {t(`condition.${c.measure}`)} <b title={String(c.value)}>{threshold(c)}</b>
        </span>
      ))}
    </div>
  );
}

function Reading({ rule }: { rule: ConditionResult }) {
  const label = t(`condition.${rule.state}`);
  if (rule.actual == null) return <span className="text-muted-foreground">{label}</span>;
  const met = rule.state === "met";
  const Icon = met ? Check : X;
  return (
    <span
      className="inline-flex flex-wrap items-center justify-end gap-0.5 font-semibold"
      title={label + " · " + String(rule.actual)}
    >
      {amount(rule, rule.actual)}
      <Icon
        aria-label={label}
        role="img"
        className={`size-3.5 shrink-0 ${met ? "text-annotated-ink" : "text-failed"}`}
      />
    </span>
  );
}

export function PairResults({
  rule,
  pairs = rule?.pairs ?? [],
  base,
  trial,
  metric,
  experimentId,
}: {
  rule?: ConditionResult;
  pairs?: ConditionResult["pairs"];
  base?: number | null;
  trial?: number | null;
  metric: string;
  experimentId?: string;
}) {
  const waiting = rule?.state === "untried";
  const repeat = rule?.repeat_trial;
  const scored = pairs.filter((p) => p.met != null);
  const max = Math.max(
    ...pairs.map((p) => Math.max(Math.abs(p.difference ?? 0), p.variation ?? 0)),
    0,
  );
  return (
    <div
      className="@container rounded-md border border-line bg-surface px-2 py-1 tabular-nums"
      data-condition={rule?.measure}
      data-state={rule?.state}
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <b title={rule && String(rule.value)}>
          {t("condition.paired_gain")} {rule && threshold(rule)}
        </b>
        <span className="text-muted-foreground">{metricName(metric)}</span>
        {rule && (
          <b className="ml-auto">
            {scored.length > 0 && (
              <>
                {scored.filter((p) => p.met).length} / {scored.length} ·{" "}
              </>
            )}
            {t(`condition.${rule.state}`)}
          </b>
        )}
      </div>
      {pairs.length > 0 && (
        <table
          className="mt-0.5 w-full table-fixed border-collapse text-right"
          aria-label={t("condition.paired_gain")}
        >
          <thead className="text-muted-foreground">
            <tr>
              <th className="w-14 text-left font-normal">seed</th>
              <th className="font-normal">
                {base != null ? t("trial.number", { number: base }) : "—"}
              </th>
              {repeat != null && (
                <th className="font-normal" title={t("condition.variationInfo")}>
                  {t("condition.variation")}
                </th>
              )}
              {!waiting && (
                <>
                  <th className="font-normal">
                    {trial != null ? t("trial.number", { number: trial }) : t("condition.result")}
                  </th>
                  <th className="hidden @min-[27rem]:table-cell" aria-hidden />
                  <th className="w-20 font-normal">{t("condition.gain")}</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {pairs.map((p) => {
              const delta = p.difference;
              const width = delta == null || !max ? 0 : (50 * Math.abs(delta)) / max;
              const color =
                delta == null || delta === 0
                  ? ""
                  : delta > 0 && p.met === false
                    ? "text-processing-ink"
                    : delta > 0
                      ? "text-annotated-ink"
                      : "text-failed";
              const seed = t("learn.seed", { seed: p.seed });
              return (
                <tr key={p.seed} data-seed-pair={p.seed} className="border-t border-line">
                  <th scope="row" className="py-0.5 text-left font-normal">
                    {experimentId && trial != null && base != null && delta != null ? (
                      <button
                        className="inline-flex cursor-pointer items-center gap-1 rounded text-action underline underline-offset-2"
                        type="button"
                        title={t("condition.curves", { seed: p.seed })}
                        onClick={() =>
                          go({
                            screen: "objects",
                            experimentId,
                            type: "figure",
                            id: null,
                            title: "",
                            where: learningWhere(
                              trial,
                              base,
                              "val_select",
                              undefined,
                              p.seed,
                              base,
                            ),
                          })
                        }
                      >
                        <ChartLine aria-hidden className="size-3.5" />
                        {p.seed}
                      </button>
                    ) : (
                      <span aria-label={seed}>{p.seed}</span>
                    )}
                  </th>
                  <td title={p.base_run != null ? t("learn.run", { run: p.base_run }) : undefined}>
                    {p.before?.toFixed(4) ?? "—"}
                  </td>
                  {repeat != null && (
                    <td data-repeat={repeat} className="text-muted-foreground">
                      {p.variation != null && p.repeat_score != null ? (
                        <button
                          type="button"
                          title={t("condition.repeatValue", {
                            trial: repeat,
                            value: p.repeat_score,
                            change: p.variation,
                          })}
                          className="cursor-pointer text-action underline underline-offset-2 disabled:cursor-default disabled:text-muted-foreground disabled:no-underline"
                          disabled={!experimentId || base == null}
                          onClick={() =>
                            experimentId &&
                            base != null &&
                            go({
                              screen: "objects",
                              experimentId,
                              type: "figure",
                              id: null,
                              title: "",
                              where: learningWhere(
                                base,
                                repeat,
                                "val_select",
                                undefined,
                                p.seed,
                                repeat,
                              ),
                            })
                          }
                        >
                          {p.variation.toFixed(4)}
                        </button>
                      ) : (
                        "—"
                      )}
                    </td>
                  )}
                  {!waiting && (
                    <>
                      <td
                        title={p.run != null ? t("learn.run", { run: p.run }) : undefined}
                        className="font-semibold"
                      >
                        {p.score?.toFixed(4) ?? "—"}
                      </td>
                      <td className="hidden px-2 @min-[27rem]:table-cell" aria-hidden>
                        <div className="relative h-2 rounded-sm bg-sheet">
                          {p.variation != null && p.variation > 0 && max > 0 && (
                            <span
                              className="absolute -inset-y-1 left-1/2 -translate-x-1/2 border-x border-processing bg-processing/15"
                              style={{ width: `${(100 * p.variation) / max}%` }}
                            />
                          )}
                          <span className="absolute inset-y-0 left-1/2 border-l border-muted-foreground" />
                          {delta != null && (
                            <span
                              className={`absolute inset-y-0 rounded-sm bg-current ${color}`}
                              style={{
                                left: `${delta < 0 ? 50 - width : 50}%`,
                                width: `${width}%`,
                              }}
                            />
                          )}
                        </div>
                      </td>
                      <td
                        className="whitespace-nowrap"
                        title={delta != null ? String(delta) : undefined}
                      >
                        <span className={`inline-flex items-center gap-1 font-semibold ${color}`}>
                          {delta == null ? "—" : signed(delta)}
                          {p.met === true ? (
                            <Check
                              className="size-3.5 text-annotated-ink"
                              aria-label={t("condition.met")}
                            />
                          ) : p.met === false ? (
                            <X
                              className="size-3.5 text-failed"
                              aria-label={t("condition.outside")}
                            />
                          ) : null}
                        </span>
                      </td>
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function Conditions({
  experimentId,
  checks: all,
  metric,
  base,
  trial,
}: {
  experimentId?: string;
  checks?: ConditionResult[];
  metric: string;
  base?: number | null;
  trial?: number | null;
}) {
  if (!all?.length) return null;
  const paired = all.find((c) => c.measure === "paired_gain");
  const checks = all.filter((c) => c.measure !== "paired_gain");
  const source =
    checks.length && checks.every((c) => c.source === checks[0].source) ? checks[0].source : null;
  const untried = checks.every((c) => c.state === "untried");
  const cutoff = checks.find((c) => c.count_score != null)?.count_score;
  return (
    <div data-conditions="" className="flex min-w-0 flex-col gap-1 text-xs tabular-nums">
      {paired && (
        <PairResults
          rule={paired}
          base={base}
          trial={trial}
          metric={metric}
          experimentId={experimentId}
        />
      )}
      {checks.length > 0 && (
        <table aria-label={t("condition.label")} className="w-full border-collapse text-right">
          <thead className="text-muted-foreground">
            <tr>
              <th className="text-left font-normal">
                {source ? t(`condition.${source}`) : t("condition.label")}
                {untried && <span className="ml-1.5">· {t("condition.untried")}</span>}
              </th>
              {base != null && (
                <th className="px-1 font-normal">{t("trial.number", { number: base })}</th>
              )}
              <th className="px-1 font-normal">{t("condition.value")}</th>
              {!untried && (
                <th className="font-normal">
                  {trial != null ? t("trial.number", { number: trial }) : t("condition.result")}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="text-small">
            {checks.map((c) => {
              const label =
                c.measure === "score"
                  ? t("path.avg", { metric: metricName(metric) })
                  : t(`condition.${c.measure}`);
              return (
                <tr
                  key={c.source + c.measure}
                  className="border-t border-line"
                  data-condition={c.measure}
                  data-state={c.state}
                >
                  <th scope="row" className="py-1 text-left font-normal">
                    {!source && (
                      <span className="mr-1 text-xs text-muted-foreground">
                        {t(`condition.${c.source}`)}
                      </span>
                    )}
                    {label}
                  </th>
                  {base != null && (
                    <td
                      title={c.base_run != null ? t("learn.run", { run: c.base_run }) : undefined}
                      className="px-1"
                    >
                      {amount(c, c.before)}
                    </td>
                  )}
                  <td
                    title={String(c.value)}
                    className="bg-sheet px-1 font-semibold whitespace-nowrap"
                  >
                    {threshold(c)}
                  </td>
                  {!untried && (
                    <td
                      className="pl-1"
                      title={c.run != null ? t("learn.run", { run: c.run }) : undefined}
                    >
                      <Reading rule={c} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {cutoff != null && (
        <span className="text-muted-foreground">{t("condition.count", { n: cutoff })}</span>
      )}
    </div>
  );
}
