import type { ChangeValues, TaskAxes } from "@/api/types";
import { changeText, lrLines } from "@/lib/changes";
import ExperimentChart from "@/components/ExperimentChart";
import { BarChart, seriesColor } from "@/components/charts";
import { t } from "@/i18n";
import { smooth } from "@/lib/chart";
import { axisWords } from "@/lib/figures";
import { clock } from "@/lib/now";

type Values = Record<string, unknown>;
interface Axis {
  key: string;
  values: Record<string, string | number | null>;
}

function axisText(axis: Axis | undefined): string {
  return axis ? t(axis.key, axis.values as Record<string, string | number>) : "";
}

interface TrainingSeries {
  key: string;
  by_epoch: boolean;
  points: { x: number; loss: number; lr: Record<string, number> }[];
  watch: { x: number; y: number }[];
  watch_failed: number[];
  /** What changed in how it trains, on the loss's axis, as values (F7). */
  changes: ({ x: number } & ChangeValues)[];
  summary: {
    steps: number;
    seen: number;
    end_loss: number;
    min_loss: number;
    mean: number | null;
    /** How the trial came out (facts._outcome): why a trial has no mean here. */
    outcome: string;
  };
}

const cell = "px-2.5 py-1.5 text-right tabular-nums";

/** Each trial's training: a table of how far each went and where its loss ended, then its loss,
 * learning rate and watch points, one row of small charts a trial. */
export function TrainingFigure({ figure }: { figure: Values }) {
  const series = (figure.series as TrainingSeries[]) ?? [];
  const metric = String(figure.metric);
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-small">
          <thead>
            <tr className="border-b border-line text-muted-foreground">
              <th className="px-2.5 py-1.5 text-left">{t("object.trial")}</th>
              <th className={cell}>{t("training.steps")}</th>
              <th className={cell}>{t("training.seen")}</th>
              <th className={cell}>{t("training.endLoss")}</th>
              <th className={cell}>{t("training.minLoss")}</th>
              <th className={cell}>{t("training.mean", { metric })}</th>
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.key} className="border-b border-line">
                <td className="px-2.5 py-1.5">{t("trial.number", { number: s.key })}</td>
                <td className={cell}>{s.summary.steps.toLocaleString()}</td>
                <td className={cell}>{s.summary.seen.toLocaleString()}</td>
                <td className={cell}>{s.summary.end_loss.toFixed(3)}</td>
                <td className={cell}>{s.summary.min_loss.toFixed(3)}</td>
                <td className={cell}>
                  {s.summary.mean !== null
                    ? s.summary.mean.toFixed(3)
                    : t(
                        s.summary.outcome === "other_scoring"
                          ? "training.otherScoring"
                          : "training.noScore",
                      )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted-foreground">{t("training.lead")}</p>
      {series.map((s) => {
        const xLabel = axisText((s.by_epoch ? figure.x : figure.x_step) as Axis);
        const trial = t("trial.number", { number: s.key });
        const smoothed = smooth(s.points.map((p) => p.loss));
        const marks = s.changes.map((c) => ({ x: c.x, label: changeText(c) }));
        return (
          <section key={s.key} className="flex flex-col gap-1" aria-label={trial}>
            <h4 className="m-0 text-small font-semibold">{trial}</h4>
            <div className="grid grid-cols-1 gap-2 min-[1200px]:grid-cols-3">
              <ExperimentChart
                title={t("training.loss", { trial })}
                xLabel={xLabel}
                yLabel={axisText(figure.y as Axis)}
                series={[
                  {
                    name: t("training.lossRaw"),
                    color: "var(--line)",
                    points: s.points.map((p) => ({ x: p.x, y: p.loss })),
                  },
                  {
                    name: t("training.lossSmooth"),
                    color: seriesColor(0),
                    points: s.points.map((p, k) => ({ x: p.x, y: smoothed[k] })),
                  },
                ]}
                marks={marks}
              />
              <ExperimentChart
                title={t("training.lr", { trial })}
                xLabel={xLabel}
                yLabel={axisText(figure.y_lr as Axis)}
                series={lrLines(s.points, (p) => p.x).map((line, k) => ({
                  name: t("training.lrGroup", { group: line.group }),
                  color: seriesColor(2 + k),
                  points: line.points,
                }))}
                marks={marks}
              />
              {s.watch.length ? (
                <ExperimentChart
                  title={t("training.watch", { trial })}
                  xLabel={axisText(figure.x as Axis)}
                  yLabel={axisText(figure.y_watch as Axis)}
                  metric
                  marks={s.by_epoch ? marks : []}
                  series={[
                    { name: t("training.watchLine"), color: seriesColor(1), points: s.watch },
                  ]}
                />
              ) : (
                <p className="m-0 self-center text-xs text-muted-foreground">
                  {t(s.watch_failed.length ? "training.watchFailed" : "training.watchNone", {
                    epochs: s.watch_failed.join(t("text.list")),
                  })}
                </p>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

interface Panel {
  key: "wall_seconds" | "latency_ms" | "memory_mb";
  y: Axis;
  limit: number | null;
  points: { x: number; y: number }[];
}

/** Each trial's run's training time, latency and memory: one panel each, its own axis, the
 * plan's limit said under it. */
export function UsageFigure({ figure }: { figure: Values }) {
  const panels = (figure.panels as Panel[]) ?? [];
  return (
    <div className="flex flex-col gap-3">
      {panels.map((panel) => {
        const categories = panel.points.map((p) => t("trial.number", { number: p.x }));
        const over = panel.points.filter((p) => panel.limit !== null && p.y > panel.limit);
        return (
          <div key={panel.key} className="flex flex-col gap-1">
            <BarChart
              categories={categories}
              series={[
                {
                  key: panel.key,
                  label: axisText(panel.y),
                  values: Object.fromEntries(panel.points.map((p, i) => [categories[i], p.y])),
                },
              ]}
              xLabel={axisText(figure.x as Axis)}
              yLabel={axisText(panel.y)}
            />
            <p className="m-0 text-xs text-muted-foreground">
              {panel.limit === null
                ? t("usage.noLimit")
                : t("usage.limit", {
                    limit: panel.key === "wall_seconds" ? clock(panel.limit) : String(panel.limit),
                  })}
              {over.length > 0 && (
                <span className="text-failed">
                  {" "}
                  {t("usage.over", {
                    trials: over
                      .map((p) => t("trial.number", { number: p.x }))
                      .join(t("text.list")),
                  })}
                </span>
              )}
            </p>
          </div>
        );
      })}
    </div>
  );
}

/** Each class's value across the trials: a row a class, a column a trial, the cell shaded in one
 * hue by its value (up to 46%, so its number stays in the text's color); none is said as none. */
export function ClassTable({ figure, axes }: { figure: Values; axes: TaskAxes | null }) {
  const trials = (figure.trials as number[]) ?? [];
  const rows = (figure.rows as { class: string; values: (number | null)[] }[]) ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="border-collapse text-small">
        <thead>
          <tr className="border-b border-line text-muted-foreground">
            <th className="px-2.5 py-1.5 text-left">{axisWords(axes).axis}</th>
            {trials.map((n) => (
              <th key={n} className={cell}>
                {t("trial.number", { number: n })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.class} className="border-b border-line">
              <td className="px-2.5 py-1.5">{row.class}</td>
              {row.values.map((v, i) => (
                <td
                  key={trials[i]}
                  className={cell}
                  style={
                    v === null
                      ? undefined
                      : {
                          background: `color-mix(in srgb, var(--chart-1) ${Math.round(v * 46)}%, transparent)`,
                        }
                  }
                >
                  {v === null ? t("classTable.none") : v.toFixed(3)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 mt-1 text-xs text-muted-foreground">
        {t("classTable.lead", { what: axisText(figure.y as Axis) })}
      </p>
    </div>
  );
}
