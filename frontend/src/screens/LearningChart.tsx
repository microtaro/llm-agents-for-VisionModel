// The same axes and selection gestures for current trials, proposed changes and held ideas.
import { useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import type { CurveSeries } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import {
  closestPoint,
  lossTrend,
  cursorForSeries,
  reviewFocus,
  selectRange,
  stepTicks,
  milestoneSteps,
  traceScale,
  traceWindow,
  traceMarkers,
  traceStyles,
  type Cursor,
  type Evidence,
  type Trace,
} from "@/lib/proposalReview";
import { metricName } from "./TrialComparison";

type PickPoint = (series: CurveSeries, point?: Cursor) => void;

const score = (n: number) => n.toFixed(4);
const trialName = (n: number) => t("trial.number", { number: n });
const seriesName = (key: CurveSeries) => t(`review.series.${key}`);
const keyOf = (row: Cursor | Trace) => row.trial;
const signed = (n: number) => (n > 0 ? "+" : "") + score(n);
function keyName(row: Trace, key: CurveSeries) {
  if (key === "loss") return t("figure.axis.loss");
  const metric = key === "train_used" || key === "train_holdout" ? row.fit_metric : row.metric;
  return metric ? metricName(metric) : "";
}

function countOf(source: Trace, key: CurveSeries) {
  return key === "train_used"
    ? source.images?.used
    : key === "train_holdout"
      ? source.images?.holdout
      : key === "val_select"
        ? source.images?.val_select
        : null;
}

function SymbolOf({ color, square }: { color: string; square: boolean }) {
  return (
    <span
      className={`block size-2.5 shrink-0 ${square ? "" : "rounded-full"}`}
      style={{ backgroundColor: color }}
      aria-hidden
    />
  );
}

function Milestones({
  rows,
  select,
  focus,
}: {
  rows: Trace[];
  select?: (p: Cursor) => void;
  focus: Cursor | null;
}) {
  const markOf = traceStyles(rows);
  const steps = milestoneSteps(rows, focus);
  const interval = focus?.from_step != null;
  const fromZero = !interval && rows.some((row) => row.from_zero != null);
  const count = steps.length + (interval || fromZero ? 1 : 0);
  const grid = { gridTemplateColumns: `minmax(3.5rem, 19%) repeat(${count},minmax(0,1fr))` };
  return (
    <div className="flex min-w-0 flex-col gap-0.5 text-xs">
      <div className="grid items-end gap-0.5 text-center text-muted-foreground" style={grid}>
        <span className="text-left">{t("learn.steps")}</span>
        {steps.map((x) => (
          <span key={x} className="whitespace-nowrap">
            {x}
          </span>
        ))}
        {interval && <span>{t("learn.rangeChange")}</span>}
        {fromZero && <span>{t("learn.fromZero")}</span>}
      </div>
      {rows.map((row) => {
        const entries = steps.map((step) => ({
          step,
          value: row.points.find(([x]) => x === step)?.[1],
          mark: row.milestones?.find((p) => p.step === step),
        }));
        const [a, b] = entries;
        const change = row.from_zero;
        return (
          <div
            key={row.trial}
            data-summary={row.trial}
            className="grid items-stretch gap-0.5"
            style={grid}
          >
            <span className="flex min-w-0 flex-col items-start justify-center">
              <b className="inline-flex items-center gap-1">
                <SymbolOf {...markOf(row)} />
                {trialName(row.trial)}
              </b>
              {row.run != null && (
                <span className="text-muted-foreground">
                  {t("learn.run", { run: row.run })}
                  {row.seed != null && <> · {t("learn.seed", { seed: row.seed })}</>}
                </span>
              )}
            </span>
            {!row.points.length ? (
              <span className="self-center text-muted-foreground" style={{ gridColumn: "2/-1" }}>
                {row.untrained ? t("path.untrained") : t("learn.missing")}
              </span>
            ) : (
              <>
                {entries.map(({ step, value, mark }) => {
                  const active =
                    focus?.trial === row.trial && (focus.step === step || focus.from_step === step);
                  return (
                    <button
                      key={step}
                      data-milestone={step}
                      type="button"
                      title={t("learn.when", { step })}
                      aria-label={
                        value != null
                          ? t("review.measurement", { trial: row.trial, step, value: score(value) })
                          : t("learn.missing")
                      }
                      aria-pressed={active}
                      disabled={!select || value == null}
                      onClick={() => select?.({ trial: row.trial, call: row.call, step })}
                      className="flex min-w-0 cursor-pointer flex-col items-center justify-center rounded border border-transparent bg-surface py-0.5 text-xs hover:border-action aria-[pressed=true]:border-action aria-[pressed=true]:bg-selected disabled:cursor-default"
                    >
                      <b className="whitespace-nowrap @min-[22rem]:text-small">
                        {value == null ? "—" : score(value)}
                      </b>
                      {!interval && mark && (
                        <span className="text-muted-foreground">
                          {change && step === 0 ? t("learn.initial") : t(`learn.${mark.kind}`)}
                        </span>
                      )}
                    </button>
                  );
                })}
                {interval && (
                  <b className="self-center whitespace-nowrap text-center @min-[22rem]:text-small">
                    {a?.value != null && b?.value != null ? signed(b.value - a.value) : "—"}
                  </b>
                )}
                {fromZero &&
                  (change ? (
                    <button
                      type="button"
                      data-step-zero={row.trial}
                      title={t("learn.initialTo", { step: change.step })}
                      disabled={!select}
                      className="cursor-pointer self-stretch rounded border border-transparent text-center font-semibold hover:border-action disabled:cursor-default @min-[22rem]:text-small"
                      onClick={() =>
                        select?.({
                          trial: row.trial,
                          call: row.call,
                          from_step: 0,
                          step: change.step,
                        })
                      }
                    >
                      <span
                        className={
                          change.difference > 0
                            ? "text-annotated-ink"
                            : change.difference < 0
                              ? "text-failed"
                              : ""
                        }
                      >
                        {signed(change.difference)}
                      </span>
                    </button>
                  ) : (
                    <span className="self-center text-center">—</span>
                  ))}
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Chart({
  review,
  choose,
  compact,
  magnify,
}: {
  review: Evidence;
  choose?: PickPoint;
  compact: boolean;
  magnify: boolean;
}) {
  const [hover, setHover] = useState<Cursor | null>(null);
  const [drag, setDrag] = useState<Cursor | null>(null);
  const ignoreClick = useRef(false);
  const { sources: all, cited: region, series } = review;
  const focus = reviewFocus(review);
  const dense = magnify && all.some((row) => row.points.length > 24);
  const expanded = dense ? traceWindow(all, focus) : undefined;
  const sources = expanded?.rows ?? all;
  const [showTrend, setShowTrend] = useState(true);
  const scale = useMemo(() => traceScale(sources), [sources]);
  const canSmooth = !expanded && series === "loss" && sources.some((row) => row.points.length > 24);
  const withTrend = canSmooth && showTrend;
  const guides = useMemo(
    () => (withTrend ? sources.map(lossTrend) : sources),
    [sources, withTrend],
  );
  if (!scale || !series) return null;
  const pick = choose ? (p: Cursor) => choose(series, p) : undefined;
  const step = focus?.step;
  const origin = focus?.from_step;
  const pos = (x: number) => scale.x(x) * 100 + "%";
  const pointer = (e: MouseEvent<HTMLButtonElement>, pin?: Cursor | null) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rows = pin ? guides.filter((r) => r.trial === pin.trial) : guides;
    return closestPoint(
      rows,
      (e.clientX - rect.left) / rect.width,
      (e.clientY - rect.top) / rect.height,
      scale,
    );
  };
  const moving = drag && hover ? selectRange(drag, hover) : null;
  const selected = moving ?? focus;
  const current = hover?.step ?? step;
  const shade = (a: number, b: number, css: string) => (
    <span
      className={`pointer-events-none absolute inset-y-0 ${css}`}
      style={{ left: pos(a), width: (scale.x(b) - scale.x(a)) * 100 + "%" }}
    />
  );
  const peaks = sources.flatMap((row) =>
    row.points.length
      ? [row.points.reduce((a, b) => ((series === "loss" ? b[1] < a[1] : b[1] > a[1]) ? b : a))[0]]
      : [],
  );
  const ticks = stepTicks(scale.steps, compact ? 6 : 7, peaks);
  const activeRow = all.find((s) => s.trial === focus?.trial);
  const markOf = traceStyles(all);
  const rows = sources.filter((s) => s.points.length);
  const foreground = rows.find((r) => r.trial === focus?.trial);
  const drawingOrder = foreground ? [...rows.filter((s) => s !== foreground), foreground] : rows;
  const markers = traceMarkers(drawingOrder, [current, origin, step]);
  const line = (row: Trace, faded = false) => (
    <polyline
      key={`${faded}/${row.trial}`}
      data-trace={faded ? "raw" : "main"}
      points={row.points.map(([x, y]) => `${scale.x(x) * 1000},${scale.y(y) * 240}`).join(" ")}
      stroke={markOf(row).color}
      strokeOpacity={faded ? 0.24 : row.points.length === 2 ? 0.65 : 1}
      strokeWidth={faded ? 1 : !withTrend && row.points.length > 80 ? 1.3 : 2.3}
      fill="none"
      strokeDasharray={
        row.points.length === 2
          ? "3 5"
          : !faded && markOf(row).square && (withTrend || row.points.length < 80)
            ? "6 3"
            : undefined
      }
      vectorEffect="non-scaling-stroke"
    />
  );
  return (
    <div
      data-proposal-chart=""
      className="@container flex min-w-0 flex-col gap-1.5 rounded-md border border-line bg-sheet p-2.5 tabular-nums"
    >
      <Milestones rows={all} select={pick} focus={focus} />
      {expanded && focus && choose && (
        <div
          data-curve-range=""
          className="flex flex-wrap items-center justify-between gap-x-2 text-small"
        >
          <b>{t("flow.span", { a: expanded.first, b: expanded.last })}</b>
          <div className="flex flex-wrap items-center gap-2">
            {(["previous", "next"] as const).map((dir) => {
              const x = expanded[dir];
              return (
                <Button
                  key={dir}
                  data-curve-move={dir}
                  className="min-h-9 pointer-coarse:min-h-11"
                  disabled={x == null}
                  onClick={() => choose(series, { trial: focus.trial, call: focus.call, step: x! })}
                >
                  {t(dir === "previous" ? "flow.prevPoint" : "flow.nextPoint")}
                </Button>
              );
            })}
            <Button
              variant="link"
              className="min-h-9 pointer-coarse:min-h-11"
              data-curve-all=""
              onClick={() => choose(series)}
            >
              {t("flow.allSteps")}
            </Button>
          </div>
        </div>
      )}
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-1 text-xs">
        {rows.every((r) => r.points.length === 2 && r.points[1][0] > r.points[0][0] + 1) && (
          <span className="font-medium">{t("learn.endpoints")}</span>
        )}
        {markers.some((m) => m.rows.length > 1) && (
          <span data-shared-key="" className="inline-flex items-center gap-1 text-muted-foreground">
            <span
              aria-hidden
              className="size-3 rounded-full"
              style={{
                background: `conic-gradient(${markOf(rows[0]).color} 50%, ${markOf(rows[1]).color} 0)`,
              }}
            />
            {t("learn.shared")}
          </span>
        )}
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          {current != null ? (
            <>
              <b>{t("learn.when", { step: current })}</b>
              {rows.map((row) => (
                <span key={row.trial} className="inline-flex items-center gap-1">
                  <SymbolOf {...markOf(row)} />
                  {row.points.find(([x]) => x === current)?.[1]?.toFixed(4) ?? "—"}
                </span>
              ))}
            </>
          ) : choose ? (
            <span className="text-muted-foreground">
              {t(dense ? "flow.zoomHint" : "learn.drag")}
            </span>
          ) : null}
        </span>
        {canSmooth && (
          <label
            className="ml-auto inline-flex cursor-pointer items-center gap-1 whitespace-nowrap"
            title={t("learn.smooth")}
          >
            <input
              type="checkbox"
              className="accent-action"
              data-trend=""
              checked={showTrend}
              onChange={(e) => setShowTrend(e.target.checked)}
            />
            <span>{t("learn.trend")}</span>
            {withTrend && <span className="text-muted-foreground">· {t("learn.raw")}</span>}
          </label>
        )}
        {region && (
          <b className="text-action">
            {t("review.span", {
              trial: region.trial,
              start: region.start_step,
              end: region.end_step,
            })}
          </b>
        )}
      </div>
      <div
        className={`relative mb-5 ml-14 mr-4 mt-0.5 ${compact ? "h-28" : "h-40 @min-[38rem]:h-52"}`}
      >
        {Array.from(new Set([scale.hi, (scale.hi + scale.lo) / 2, scale.lo])).map((v) => (
          <div
            key={v}
            className="pointer-events-none absolute inset-x-0 border-t border-line"
            style={{ top: scale.y(v) * 100 + "%" }}
          >
            <span className="absolute right-full whitespace-nowrap -translate-y-1/2 pr-3.5 text-xs text-muted-foreground">
              {score(v)}
            </span>
          </div>
        ))}
        <button
          type="button"
          data-curve-plot=""
          disabled={!pick}
          aria-label={t("review.pickPoint", { measure: keyName(rows[0], series) })}
          className="relative block size-full cursor-crosshair touch-pan-y select-none border-0 bg-transparent p-0 focus-visible:outline-action disabled:cursor-default"
          onPointerDown={(e: PointerEvent<HTMLButtonElement>) => {
            if (!e.isPrimary || e.button !== 0) return;
            ignoreClick.current = false;
            const start = pointer(e);
            if (!start) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag(start);
            setHover(start);
          }}
          onPointerMove={(e) => setHover(pointer(e, drag) ?? null)}
          onPointerLeave={() => {
            if (!drag) setHover(null);
          }}
          onPointerCancel={() => {
            setDrag(null);
            setHover(null);
          }}
          onPointerUp={(e) => {
            if (!drag) return;
            const end = pointer(e, drag);
            setHover(null);
            setDrag(null);
            ignoreClick.current = true;
            if (end) pick?.(selectRange(drag, end));
          }}
          onClick={(e) => {
            if (ignoreClick.current) {
              ignoreClick.current = false;
              return;
            }
            const point = e.detail
              ? pointer(e)
              : (focus ?? { trial: rows[0].trial, call: rows[0].call, step: rows[0].points[0][0] });
            if (point) pick?.(point);
          }}
        >
          {region &&
            shade(
              region.start_step,
              region.end_step,
              "border-x border-dashed border-action/60 bg-action/10",
            )}
          {(moving || review.point) &&
            selected?.from_step != null &&
            shade(selected.from_step, selected.step, "border-x border-ink/50 bg-ink/10")}
          <svg
            aria-hidden
            viewBox="0 0 1000 240"
            preserveAspectRatio="none"
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
          >
            {withTrend &&
              rows.filter((row) => row.points.length > 24).map((row) => line(row, true))}
            {guides.filter((row) => row.points.length).map((row) => line(row))}
          </svg>
          {current != null && (
            <span
              className="pointer-events-none absolute inset-y-0 border-l border-dashed border-muted-foreground"
              style={{ left: pos(current) }}
            />
          )}
          {markers.map(({ x, y, rows: group }) => {
            const row = group.at(-1)!;
            const shared = group.length > 1;
            const selected = (x === step || x === origin) && row.trial === focus?.trial;
            return (
              <span
                key={`${row.trial}/${x}`}
                data-trial-point={row.trial}
                data-shared={shared ? group.map((s) => s.trial).join(" ") : undefined}
                className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 border border-surface ${!shared && markOf(row).square ? "" : "rounded-full"} ${selected ? "size-3.5 ring-2 ring-action ring-offset-1" : shared ? "size-3.5" : "size-2.5"}`}
                style={{
                  left: pos(x),
                  top: scale.y(y) * 100 + "%",
                  background: shared
                    ? `conic-gradient(${group.map((s, i) => `${markOf(s).color} ${(100 * i) / group.length}% ${(100 * (i + 1)) / group.length}%`).join(",")})`
                    : markOf(row).color,
                }}
              />
            );
          })}
        </button>
        {ticks.map((x) => (
          <span
            key={x}
            className="pointer-events-none absolute top-full whitespace-nowrap -translate-x-1/2 text-xs text-muted-foreground"
            style={{ left: pos(x) }}
          >
            {x}
          </span>
        ))}
      </div>
      {!compact && choose && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="mr-auto text-muted-foreground">{t("learn.steps")}</span>
          {focus && activeRow && activeRow.points.some(([x]) => x < focus.step) && (
            <select
              data-curve-control="start"
              aria-label={t("learn.before")}
              className="max-w-full rounded border border-line bg-surface p-1"
              value={origin ?? ""}
              onChange={(e) =>
                choose(series, {
                  ...focus,
                  from_step: e.target.value === "" ? undefined : Number(e.target.value),
                })
              }
            >
              <option value="">{t("learn.pointOnly")}</option>
              {activeRow.points
                .filter(([x]) => x < focus.step)
                .map(([x]) => (
                  <option key={x} value={x}>
                    {t("learn.startAt", { step: x })}
                  </option>
                ))}
            </select>
          )}
          <select
            data-curve-control="point"
            aria-label={t("review.locate")}
            className="max-w-full rounded border border-line bg-surface p-1"
            value={focus ? `${keyOf(focus)}/${focus.step}` : ""}
            onChange={(e) => {
              const [id, x] = e.target.value.split("/").map(Number);
              const row = all.find((r) => keyOf(r) === id);
              if (row)
                choose(series, {
                  call: row.call,
                  trial: row.trial,
                  step: x,
                  from_step:
                    origin != null && row.trial === focus?.trial && origin < x ? origin : undefined,
                });
            }}
          >
            {!focus && (
              <option disabled value="">
                {t("review.locate")}
              </option>
            )}
            {all
              .filter((row) => row.points.length)
              .map((row) => (
                <optgroup key={row.trial} label={trialName(row.trial)}>
                  {row.points.map(([x, y]) => (
                    <option key={x} value={`${keyOf(row)}/${x}`}>
                      {trialName(row.trial)} · {x} · {score(y)}
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>
          {!expanded && (review.point || review.missing_point) && (
            <Button variant="link" className="text-xs" onClick={() => choose(series)}>
              {t("learn.reset")}
            </Button>
          )}
        </div>
      )}
      {!compact && (
        <AtStep
          review={review}
          select={choose ? (key) => choose(key, cursorForSeries(review, key)) : undefined}
        />
      )}
    </div>
  );
}

function AtStep({ review, select }: { review: Evidence; select?: (key: CurveSeries) => void }) {
  const { point, at_step: row } = review;
  if (!point || !row) return null;
  const source = review.sources.find((s) => s.trial === point.trial);
  if (!source) return null;
  return (
    <section
      data-at-step=""
      className="flex min-w-0 flex-col gap-1 border-t border-line pt-1.5 text-xs"
    >
      <div className="flex flex-wrap items-baseline gap-2">
        <b>
          {review.from_point
            ? t("learn.selection", {
                trial: point.trial,
                series: seriesName(review.series!),
                from: review.from_point.step,
                to: point.step,
              })
            : t("review.atStep", { trial: point.trial, step: point.step })}
        </b>
        {row.epoch != null && (
          <span className="text-muted-foreground">
            {t("review.epoch", { n: Number(row.epoch.toFixed(2)) })}
          </span>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(5.5rem,1fr))] gap-1">
        {(Object.keys(row.values) as CurveSeries[]).map((key) => {
          const value = row.values[key];
          if (value == null) return null;
          const label = keyName(source, key);
          const count = countOf(source, key);
          const before = review.at_start?.values[key];
          return (
            <button
              type="button"
              key={key}
              data-series={key}
              disabled={!select || !source.points.length || !review.available.includes(key)}
              aria-pressed={key === review.series}
              onClick={() => select?.(key)}
              className={`flex min-w-0 cursor-pointer flex-col items-start rounded border p-1 text-left [overflow-wrap:anywhere] hover:border-action disabled:cursor-default ${key === review.series ? "border-action/40 bg-selected" : "border-line bg-surface"}`}
            >
              <span>
                {seriesName(key)}{" "}
                {review.from_point && before == null && t("learn.onlyAt", { step: point.step })}
              </span>
              <b className="text-small">
                {before != null && (
                  <span className="font-normal text-muted-foreground">{score(before)} → </span>
                )}
                {score(value)}
              </b>
              <span className="text-muted-foreground">
                {key !== "loss" && label} {count != null && t("common.images", { count })}
              </span>
            </button>
          );
        })}
      </div>
      {Object.keys(row.lr).length > 0 && (
        <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-muted-foreground">
          <b>{t("review.recordedRate")}</b>
          {Object.entries(row.lr).map(([name, rate]) => (
            <span key={name} className="min-w-0 [overflow-wrap:anywhere]">
              {name} <b className="text-ink">{Number(rate.toPrecision(5))}</b>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

export function LearningChart({
  review,
  heading,
  choose,
  compact = false,
  magnify = false,
}: {
  review: Evidence;
  heading: string;
  choose?: PickPoint;
  compact?: boolean;
  magnify?: boolean;
}) {
  const { sources, series, available } = review;
  if (!series) return null;
  const first = sources.find((s) => s.points.length);
  const count = first ? countOf(first, series) : null;
  const up = series !== "loss";
  return (
    <div data-learning="" className="flex min-w-0 flex-col gap-1.5 text-small">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <b>{heading}</b>
        {first && (
          <b className="text-xs" title={t(up ? "learn.increase" : "learn.decrease")}>
            {keyName(first, series)} {up ? "↑" : "↓"}
          </b>
        )}
        {count != null &&
          sources.every((s) => !s.points.length || countOf(s, series) === count) && (
            <span className="text-xs text-muted-foreground">{t("common.images", { count })}</span>
          )}
        {new Set(sources.filter((r) => r.points.length && r.seed != null).map((r) => r.seed)).size >
          1 && (
          <span className="text-xs font-medium text-processing-ink" data-mixed-seeds="">
            {t("learn.mixed")}
          </span>
        )}
        <select
          data-curve-control="series"
          aria-label={t("review.selectSeries")}
          value={series}
          disabled={!choose}
          className="ml-auto max-w-full rounded border border-line bg-surface p-1 text-small"
          onChange={(e) =>
            choose?.(
              e.target.value as CurveSeries,
              cursorForSeries(review, e.target.value as CurveSeries),
            )
          }
        >
          {!available.includes(series) && <option value={series}>{seriesName(series)}</option>}
          {available.map((v) => (
            <option key={v} value={v}>
              {seriesName(v)}
            </option>
          ))}
        </select>
      </div>
      {review.missing_point && (
        <span role="status" className="text-failed">
          {t("review.noPoint")}
        </span>
      )}
      {first ? (
        <Chart review={review} choose={choose} compact={compact} magnify={magnify} />
      ) : (
        <span role="status" className="text-muted-foreground">
          {t("review.seriesMissing")}
        </span>
      )}
    </div>
  );
}
