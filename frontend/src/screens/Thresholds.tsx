import { useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { go } from "@/lib/route";
import {
  thresholdBands,
  thresholdRows,
  thresholdsRoute,
  type ThresholdFigure,
} from "@/lib/thresholds";

const measures = ["missed", "extra"] as const;

export function Thresholds({
  figure,
  experimentId,
  archived,
}: {
  figure: ThresholdFigure;
  experimentId: string;
  archived: boolean;
}) {
  const [all, setAll] = useState(false);
  const table = thresholdRows(figure);
  const same = table.filter((row) => row.unchanged);
  const rows = all ? table : table.filter((row) => !row.unchanged);
  const bands = thresholdBands(figure);
  const { trial, runs, count_score, cutoff, limits, common } = figure;
  const select = (score: number) =>
    go(thresholdsRoute(experimentId, trial, score, limits), "select");
  return (
    <div className="flex min-w-0 flex-col gap-2 text-body tabular-nums" data-thresholds={cutoff}>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <b>{t("cutoff.overview", { n: figure.images, iou: figure.iou })}</b>
          {archived ? (
            <b>{t("change.threshold", { score: cutoff })}</b>
          ) : (
            <form
              key={JSON.stringify([cutoff, limits])}
              className="flex flex-wrap items-center gap-2 text-small"
              onSubmit={(e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                const max = Object.fromEntries(
                  measures.flatMap((k) => {
                    const name = "max_" + k;
                    const value = form.get(name);
                    return value ? [[name, Number(value)]] : [];
                  }),
                );
                go(thresholdsRoute(experimentId, trial, Number(form.get("cutoff")), max), "select");
              }}
            >
              <label className="flex items-center gap-1">
                {t("figure.axis.cutoff")}
                <input
                  name="cutoff"
                  className="w-24 rounded border border-line bg-surface px-1.5 py-1"
                  type="number"
                  min={0}
                  max={1}
                  step="any"
                  defaultValue={cutoff}
                  required
                />
              </label>
              {measures.map((key) => (
                <label key={key} className="flex items-center gap-1">
                  {t(`condition.${key}`)} ≤
                  <input
                    name={"max_" + key}
                    className="w-20 rounded border border-line bg-surface px-1.5 py-1"
                    type="number"
                    min={0}
                    max={Number.MAX_SAFE_INTEGER}
                    step={1}
                    defaultValue={limits?.[`max_${key}`]}
                    placeholder={t("cutoff.any")}
                  />
                </label>
              ))}
              <Button size="small" type="submit">
                {t("cutoff.preview")}
              </Button>
            </form>
          )}
        </div>
        <span className="text-small text-muted-foreground">
          {t("cutoff.fixed", { score: count_score })}
        </span>
      </header>
      {common && (
        <div
          data-common={common.state}
          className="rounded border border-line bg-sheet px-2.5 py-1.5 text-small"
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <b
              className={
                common.state === "possible" && common.at_cutoff
                  ? "text-annotated-ink"
                  : "text-processing-ink"
              }
            >
              {t(
                common.state === "possible"
                  ? common.at_cutoff
                    ? "cutoff.met"
                    : "cutoff.other"
                  : `cutoff.${common.state}`,
                { score: cutoff },
              )}
            </b>
            {measures.map(
              (key) =>
                limits?.[`max_${key}`] != null && (
                  <span key={key}>
                    {t(`condition.${key}`)} ≤ {limits[`max_${key}`]}
                  </span>
                ),
            )}
            {!archived && common.state === "possible" && !common.at_cutoff && (
              <Button size="small" onClick={() => select(common.example)}>
                {t("cutoff.example", { score: common.example })}
              </Button>
            )}
            {!archived && (
              <Button
                size="small"
                variant="link"
                onClick={() => go(thresholdsRoute(experimentId, trial, cutoff), "select")}
              >
                {t("cutoff.clear")}
              </Button>
            )}
          </div>
          {bands.length > 0 && (
            <div
              className="mt-1.5 grid grid-cols-[auto_minmax(6rem,1fr)_auto] items-center gap-x-3 gap-y-1 text-xs"
              data-bands=""
            >
              <span>{t("cutoff.bounds")}</span>
              <span className="flex justify-between text-muted-foreground">
                <span>{bands[0].lo}</span>
                <span>{t("figure.axis.cutoff")}</span>
                <span>{bands[0].hi}</span>
              </span>
              <span className="text-right">{t("cutoff.marker", { score: cutoff })}</span>
              {bands.map((b) => (
                <div key={b.seed ?? "common"} className="contents">
                  <span className={b.seed == null ? "font-semibold" : ""}>
                    {b.seed == null ? t("cutoff.common") : t("learn.seed", { seed: b.seed })}
                  </span>
                  <span className="relative h-2 rounded-sm bg-track" aria-hidden>
                    {b.possible && (
                      <span
                        className={`absolute inset-y-0 min-w-px rounded-sm ${b.seed == null ? "bg-annotated" : "bg-action"}`}
                        style={{ left: b.left + "%", width: b.width + "%" }}
                      />
                    )}
                    <span
                      className="absolute -inset-y-0.5 border-l-2 border-foreground"
                      style={{ left: b.marker + "%" }}
                    />
                  </span>
                  <b className="text-right">
                    {b.possible
                      ? t("cutoff.approx", {
                          start: Number((b.bounds.gt ?? 0).toFixed(4)),
                          end: Number(b.bounds.le!.toFixed(4)),
                        })
                      : t("cutoff.empty")}
                  </b>
                </div>
              ))}
            </div>
          )}
          {common.state !== "unavailable" && (
            <details className="mt-1 text-xs">
              <summary className="cursor-pointer text-action">{t("cutoff.exact")}</summary>
              <div className="mt-1 flex flex-col gap-0.5">
                {[
                  ...runs.map((run) => ({
                    label: t("learn.seed", { seed: run.seed }),
                    bounds: run.bounds,
                  })),
                  { label: t("cutoff.common"), bounds: common },
                ].map(
                  ({ label, bounds }) =>
                    bounds && (
                      <div key={label} className="flex flex-wrap items-center gap-2">
                        <b className="min-w-24">{label}</b>
                        {bounds.le == null ? (
                          t("cutoff.unreachable")
                        ) : bounds.gt != null && bounds.gt >= bounds.le ? (
                          <span>
                            {t("condition.extra")}　{t("figure.axis.cutoff")} &gt; {bounds.gt}　·　
                            {t("condition.missed")}　{t("figure.axis.cutoff")} ≤ {bounds.le}
                          </span>
                        ) : (
                          <span>
                            {bounds.gt == null ? "0 ≤ " : bounds.gt + " < "}
                            {t("figure.axis.cutoff")} ≤ {bounds.le}
                          </span>
                        )}
                      </div>
                    ),
                )}
              </div>
            </details>
          )}
        </div>
      )}
      {runs.map(
        (run) =>
          run.missing && (
            <span key={run.seed} className="text-small text-failed">
              {t("learn.seed", { seed: run.seed })} · {t(`missing.${run.missing}`)}
            </span>
          ),
      )}
      {rows.length > 0 && (
        <>
          <div className="max-w-full overflow-x-auto">
            <table
              className="w-full table-fixed border-collapse text-center text-small"
              style={{ minWidth: 7.2 + runs.length * 13 + "rem" }}
            >
              <thead>
                <tr className="border-b border-line">
                  <th rowSpan={2} className="w-[7.2rem] text-left">
                    {t("figure.axis.cutoff")}
                  </th>
                  {runs.map((run) => (
                    <th key={run.seed} colSpan={2} className="border-l border-line py-1">
                      {t("learn.run", { run: run.run })} · {t("learn.seed", { seed: run.seed })}
                    </th>
                  ))}
                </tr>
                <tr>
                  {runs.map((run) =>
                    measures.map((key) => (
                      <th
                        key={run.seed + key}
                        className={key === "missed" ? "border-l border-line py-1" : "py-1"}
                      >
                        {t(`condition.${key}`)} ↓
                      </th>
                    )),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.cutoff}
                    data-cutoff={row.cutoff}
                    aria-current={row.selected}
                    className={`border-t border-line ${row.selected ? "bg-selected font-semibold" : ""}`}
                  >
                    <th scope="row" className="text-left font-normal">
                      {archived ? (
                        <span className="[overflow-wrap:anywhere]">{row.cutoff}</span>
                      ) : (
                        <Button
                          size="small"
                          variant="link"
                          className="max-w-full whitespace-normal [overflow-wrap:anywhere]"
                          aria-pressed={row.selected}
                          onClick={() => select(row.cutoff)}
                        >
                          {row.cutoff}
                        </Button>
                      )}
                      {row.fixed && <b className="ml-1 text-xs">{t("cutoff.base")}</b>}
                    </th>
                    {row.runs.map((counts, i) =>
                      measures.map((key) => {
                        const cell = counts?.[key];
                        return (
                          <td
                            key={runs[i].seed + key}
                            className={`px-2 py-1 ${key === "missed" ? "border-l border-line" : ""}`}
                          >
                            {cell ? (
                              <>
                                <span className="whitespace-nowrap">
                                  <b>{cell.count}</b>
                                  {cell.met != null && (
                                    <b className={cell.met ? "text-annotated-ink" : "text-failed"}>
                                      {cell.met ? " ✓" : " ×"}
                                    </b>
                                  )}
                                  {cell.diff !== 0 && (
                                    <span
                                      className={
                                        cell.diff < 0 ? "text-annotated-ink" : "text-failed"
                                      }
                                    >
                                      {" "}
                                      ({cell.diff > 0 ? "+" : "−"}
                                      {Math.abs(cell.diff)})
                                    </span>
                                  )}
                                </span>
                                <span
                                  className="relative mt-0.5 block h-2 rounded-sm bg-track"
                                  aria-hidden
                                >
                                  <span
                                    className={`block h-full rounded-sm ${key === "missed" ? "bg-processing" : "bg-action"}`}
                                    style={{ width: cell.width + "%" }}
                                  />
                                  <span
                                    className="absolute -inset-y-0.5 border-l-2 border-foreground"
                                    style={{ left: cell.reference + "%" }}
                                  />
                                </span>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                        );
                      }),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {same.length > 0 && (
            <Button
              className="self-start text-xs"
              variant="link"
              aria-expanded={all}
              onClick={() => setAll(!all)}
            >
              {t(all ? "cutoff.fold" : "cutoff.identical", { n: same.length })}
            </Button>
          )}
          <span className="text-xs text-muted-foreground">{t("cutoff.guide")}</span>
        </>
      )}
    </div>
  );
}
