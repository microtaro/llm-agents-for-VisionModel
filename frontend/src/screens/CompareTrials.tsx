// A person can inspect two scored trials together. The original trial.base is
// immutable: the pair visible on the right and sent to the worker is a − b.
import { ArrowRight, ArrowRightLeft } from "lucide-react";
import type { ReactNode } from "react";
import type { TrialPath, ObjectSet } from "@/api/types";
import { Button } from "@/components/ui/button";
import { PairResults } from "./Conditions";
import { t } from "@/i18n";
import { differencePositions, measuredOn, signed } from "@/lib/cards";
import {
  bandCounts,
  comparisonRoute,
  costPlot,
  deviceKey,
  type BySize,
  type Comparison,
  type Cost,
  type Representative,
} from "@/lib/comparison";
import { errorText } from "@/lib/errorText";
import { selectionRoute } from "@/lib/imageChanges";
import { go, showPath } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { ComparisonView } from "./ResultViews";
import { metricName } from "./TrialComparison";

const note = "text-xs text-muted-foreground";
const panel = "flex min-w-0 flex-col gap-2 rounded border border-line bg-surface p-3";
const label = (number: number) => t("trial.number", { number });

function Plot({
  paths,
  a,
  b,
  choose,
  cost,
  setCost,
}: {
  paths: TrialPath[];
  a: number;
  b: number;
  choose: (n: number) => void;
  cost: Cost;
  setCost: (cost: Cost) => void;
}) {
  const plot = costPlot(
    paths.map((p) => p.card),
    cost,
  );
  const devices = new Set(
    paths.flatMap((p) =>
      p.card.usage?.[cost] != null && p.card.mean !== null
        ? [deviceKey(p.card.usage.measured_on)]
        : [],
    ),
  );
  const score = t("pair.score", { metric: metricName(paths[0].metric) });
  return (
    <section data-cost={cost} className={panel}>
      <header className="flex flex-wrap items-center gap-2">
        <b className="mr-auto">{t("pair.plot")}</b>
        {(["latency_ms", "memory_mb"] as const).map((k) => (
          <Button
            key={k}
            size="small"
            variant={k === cost ? "primary" : "default"}
            aria-pressed={k === cost}
            onClick={() => setCost(k)}
          >
            {t(k === "latency_ms" ? "path.latency" : "path.memory")}
          </Button>
        ))}
      </header>
      {!plot ? (
        <p>{t("pair.invisible")}</p>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-1 text-xs">
            <b>{score}</b>
            {devices.size > 1 && <span className="rounded bg-draft px-1">{t("pair.devices")}</span>}
            {devices.has(null) && <span>{t("pair.recorded")}</span>}
            {paths.length > plot.points.length && (
              <span>{t("pair.omitted", { count: paths.length - plot.points.length })}</span>
            )}
          </div>
          <div
            className="relative my-1 mr-4 ml-14 h-52 border-b border-l border-line text-xs tabular-nums"
            data-scatter=""
          >
            {[0, 0.25, 0.5, 0.75, 1].map((ratio) => (
              <div
                key={ratio}
                className="absolute inset-x-0 flex h-px items-center bg-line/60"
                style={{ bottom: `${ratio * 100}%` }}
              >
                <span className="absolute right-full mr-2 text-muted-foreground">
                  {(plot.low + (plot.high - plot.low) * ratio).toFixed(4)}
                </span>
              </div>
            ))}
            {[0, 0.5, 1].map((ratio) => (
              <div
                key={ratio}
                className="absolute inset-y-0 flex w-px justify-center bg-line/60"
                style={{ left: `${100 * ratio}%` }}
              >
                <span className="absolute top-full mt-1 text-muted-foreground">
                  {Number((plot.maxX * ratio).toFixed(2))}
                </span>
              </div>
            ))}
            {plot.points.map((p) => {
              const selected = p.trial === a,
                base = p.trial === b;
              const tip = `${label(p.trial)} · ${paths.find((path) => path.trial === p.trial)?.model ?? ""} · ${p.y.toFixed(4)} · ${p.x} ${t(cost === "latency_ms" ? "path.latency" : "path.memory")}`;
              return (
                <button
                  key={p.trial}
                  type="button"
                  data-point={p.trial}
                  onClick={() => choose(p.trial)}
                  title={tip}
                  aria-label={tip}
                  aria-pressed={selected}
                  style={{ left: `${p.left}%`, top: `${p.top}%` }}
                  className={`absolute flex size-6 -translate-1/2 cursor-pointer items-center justify-center border-2 p-0 font-bold shadow-sm hover:z-30 hover:outline-2 hover:outline-primary focus-visible:z-30 ${selected ? "z-20 rounded-full border-action bg-action text-primary-foreground" : base ? "z-10 rounded border-ink bg-sheet text-ink" : "rounded-full border-muted-foreground bg-surface text-muted-foreground"}`}
                >
                  {p.trial}
                </button>
              );
            })}
          </div>
          <div className="mt-3 flex flex-wrap justify-between gap-1 text-xs">
            <span className="text-muted-foreground">{t("pair.choose")}</span>
            <b>{t(cost === "latency_ms" ? "path.latency" : "path.memory")} →</b>
          </div>
        </>
      )}
    </section>
  );
}

function Diff({ pair }: { pair: Comparison }) {
  const { a, b, diff, paired, outcome } = pair;
  const [lo, hi] = paired.interval95;
  const { left, width, point } = differencePositions(diff, paired.interval95);
  const text = t("compare.range", { lo: signed(lo), hi: signed(hi) });
  return (
    <div data-interval="" className="flex flex-col gap-1 rounded bg-sheet p-2 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <b>{t("pair.score", { metric: metricName(pair.metric) })}</b>
        <span className="flex items-center gap-1.5">
          {b.mean.toFixed(4)}
          <ArrowRight className="size-3.5" aria-hidden />
          {a.mean.toFixed(4)}
        </span>
        <b className="text-heading">{signed(diff)}</b>
      </div>
      <div className="relative mx-1.5 h-6 text-[color:var(--chart-1)]" role="img" aria-label={text}>
        <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <span className="absolute inset-y-0 left-1/2 border-l border-dashed border-ink" />
        <span
          className="absolute top-1/2 h-1 -translate-y-1/2 rounded bg-current"
          style={{ left: `${left}%`, width: `${width}%` }}
        />
        <span
          className="absolute top-1/2 size-3 -translate-1/2 rounded-full border-2 border-surface bg-current"
          style={{ left: `${point}%` }}
        />
        <span className="absolute top-1/2 left-1/2 -translate-x-1/2 bg-sheet text-xs text-ink">
          0
        </span>
      </div>
      <div className={`flex flex-wrap justify-between gap-x-2 ${note}`}>
        <span>
          {t("compare.interval")}　{text}
        </span>
        <span>
          {paired.runs.every((n) => n === 1)
            ? t("pair.oneRun")
            : t("summary.samples", { base: paired.runs[1], trial: paired.runs[0] })}
        </span>
      </div>
      <b className="text-small">
        {t(
          outcome === "within"
            ? "compare.within"
            : outcome === "better"
              ? "compare.above"
              : "compare.below",
        )}
      </b>
    </div>
  );
}

function Measures({
  a,
  b,
  numbers,
}: {
  a: Representative;
  b: Representative;
  numbers: [number, number];
}) {
  const cost = (k: Cost, n: number | null, m: number | null) => {
    const max = Math.max(n ?? 0, m ?? 0);
    const side = (v: number | null, after = false) => (
      <div className="flex flex-col gap-0.5">
        <b>{v == null ? t("path.unknown") : Number(v.toFixed(3))}</b>
        {v != null && (
          <div className="h-1 rounded-sm bg-line/60">
            <div
              className={`h-full rounded-sm ${after ? "bg-action" : "bg-muted-foreground"}`}
              style={{ width: max ? `${(100 * v) / max}%` : "0%" }}
            />
          </div>
        )}
      </div>
    );
    return (
      <>
        <span className={note}>{t(k === "latency_ms" ? "path.latency" : "path.memory")}</span>
        {side(n)}
        {side(m, true)}
      </>
    );
  };
  const left = deviceKey(b.usage.measured_on),
    right = deviceKey(a.usage.measured_on);
  const devicesDiffer = left !== right && left && right;
  const devicesMissing = !left || !right;
  const cell = (title: string, f: (p: Representative) => ReactNode) => (
    <>
      <span className={note}>{title}</span>
      {[b, a].map((v, index) => (
        <span key={index}>{f(v)}</span>
      ))}
    </>
  );
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1.2fr)] items-center gap-x-3 gap-y-1.5 text-small tabular-nums [overflow-wrap:anywhere]">
      <b>{t("pair.representative")}</b>
      {[b, a].map((p, i) => (
        <div key={i} className="flex flex-col">
          <b className={i ? "text-action" : "text-ink"}>{label(numbers[1 - i])}</b>
          <span className={note}>{t("path.measured", { run: p.run, seed: p.seed })}</span>
        </div>
      ))}
      {(devicesMissing || devicesDiffer) && (
        <b className="col-span-full rounded bg-draft p-1 text-xs">
          {t(devicesMissing ? "pair.incomplete" : "pair.device")}
        </b>
      )}
      {devicesMissing || devicesDiffer ? (
        cell(t("pair.deviceLabel"), (p) =>
          deviceKey(p.usage.measured_on) ? measuredOn(p.usage.measured_on) : t("pair.unknown"),
        )
      ) : (
        <>
          <span className={note}>{t("pair.deviceLabel")}</span>
          <span className="col-span-2 text-xs">
            {a.usage.measured_on?.gpu ?? measuredOn(a.usage.measured_on)}
          </span>
        </>
      )}
      {cost("latency_ms", b.usage.latency_ms, a.usage.latency_ms)}
      {cost("memory_mb", b.usage.memory_mb, a.usage.memory_mb)}
      {a.counts && b.counts && (
        <>
          <div className="col-span-full border-t border-line pt-1 text-xs text-muted-foreground">
            {a.count_score != null
              ? t("pair.repScore", { score: a.count_score })
              : t("path.unknown")}
          </div>
          {cell(t("path.missed"), (p) => (
            <b>{p.counts?.missed}</b>
          ))}
          {cell(t("path.extra"), (p) => (
            <b>{p.counts?.extra}</b>
          ))}
        </>
      )}
    </div>
  );
}

function SizeDetails({ a, b, l, r }: { a: number; b: number; l: BySize; r: BySize }) {
  if (l.missing || r.missing)
    return <span className={note}>{t(`missing.${l.missing ?? r.missing}`)}</span>;
  const band = (row: BySize, k: string) => {
    const found = bandCounts(row, k);
    if (!found) return <span>{t("path.unknown")}</span>;
    if (!found.total) return <span className={note}>{t("pair.noTruth")}</span>;
    return (
      <span className="flex items-center gap-1.5 tabular-nums">
        {t("pair.band", found)}
        <span className="h-1.5 max-w-32 flex-1 rounded-sm bg-line/60">
          <span
            className="block h-full rounded-sm bg-failed"
            style={{ width: `${(100 * found.missed) / found.total}%` }}
          />
        </span>
      </span>
    );
  };
  return (
    <div className="mt-1.5 flex flex-col gap-1.5 text-small">
      <div className="grid grid-cols-3 gap-2">
        <span className={note}>{t("pair.sizeHead")}</span>
        <b>{label(b)}</b>
        <b>{label(a)}</b>
      </div>
      {l.categories?.map((k) => (
        <div className="grid grid-cols-3 gap-2" key={k}>
          <span className={note}>{t(`figure.size.${k}`)}</span>
          {band(l, k)}
          {band(r, k)}
        </div>
      ))}
    </div>
  );
}

export function CompareTrials({
  experimentId,
  comparison,
}: {
  experimentId: string;
  comparison: Comparison;
}) {
  const found = useApi<ObjectSet<TrialPath>>(`/v1/experiments/${experimentId}/objects/trial_path`);

  const [a, b] = comparison.numbers;
  const { cost } = comparison;
  const sizes = Boolean(comparison.b.by_size && comparison.a.by_size);
  const change = (next: Cost, open = sizes) =>
    go(comparisonRoute(experimentId, a, b, next, open), "select");
  const paths = found.data?.items ?? [];
  const scored = paths.filter((p) => p.card.mean != null);
  const focus = paths.find((p) => p.trial === a);
  const swap = () => go(comparisonRoute(experimentId, b, a, cost, sizes), "select");
  const choose = (number: number) =>
    number === b ? swap() : go(comparisonRoute(experimentId, number, b, cost, sizes), "select");
  const select = (side: "a" | "b", value: number, other: number) => (
    <label className="flex min-w-0 flex-col gap-1">
      <span className={note}>{t(side === "a" ? "pair.selectA" : "compare.b")}</span>
      <select
        data-pair={side}
        className="max-w-full rounded border border-line bg-sheet px-2 py-1.5 font-semibold"
        value={value}
        onChange={(e) => {
          const otherNumber = Number(e.target.value);
          if (side === "a") choose(otherNumber);
          else go(comparisonRoute(experimentId, a, otherNumber, cost, sizes), "select");
        }}
      >
        {scored
          .filter((p) => p.trial !== other || p.trial === value)
          .map((p) => (
            <option key={p.trial} value={p.trial}>
              {label(p.trial)} · {p.model ?? p.card.aim}
            </option>
          ))}
      </select>
    </label>
  );
  if (comparison.missing) return <p className={note}>{t(`missing.${comparison.missing}`)}</p>;
  const before = comparison.b.representative,
    after = comparison.a.representative;
  return (
    <section data-pair-view="" className="@container flex min-w-0 flex-col gap-2 text-small">
      {found.error && <span className="text-failed">{errorText(found.error)}</span>}
      {scored.length > 0 && (
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-x-2 gap-y-1.5 rounded border border-line bg-surface p-2.5">
          {select("b", b, a)}
          <Button
            size="small"
            title={t("pair.reverse")}
            aria-label={t("pair.reverse")}
            onClick={swap}
          >
            <ArrowRightLeft className="size-4" />
          </Button>
          {select("a", a, b)}
        </div>
      )}
      {a === b ? (
        <span>{t("pair.same")}</span>
      ) : (
        <>
          <div className="grid min-w-0 grid-cols-1 items-start gap-2 @min-[48rem]:grid-cols-[1.08fr_1fr]">
            <section className={panel}>
              <Diff pair={comparison} />
              {comparison.seed_order && comparison.by_seed && comparison.by_seed.length > 1 && (
                <PairResults
                  pairs={comparison.by_seed}
                  base={b}
                  trial={a}
                  metric={comparison.metric}
                  experimentId={experimentId}
                />
              )}
              {before && after && <Measures a={after} b={before} numbers={comparison.numbers} />}
            </section>
            {!!paths.length && (
              <Plot paths={paths} a={a} b={b} choose={choose} cost={cost} setCost={change} />
            )}
          </div>
          <div className={panel}>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              {focus && focus.task !== "features" && (
                <Button
                  size="small"
                  onClick={() => go(selectionRoute(experimentId, { trial: a, against: b }, "all"))}
                >
                  {t("change.open")}
                </Button>
              )}
              {[b, a].map((n) => (
                <Button
                  key={n}
                  variant="link"
                  size="small"
                  onClick={() => showPath(experimentId, n)}
                >
                  {t("pair.result", { trial: n })}
                </Button>
              ))}
            </div>
            {before?.counts && after?.counts && (
              <div>
                <Button
                  size="small"
                  variant="link"
                  aria-expanded={sizes}
                  onClick={() => change(cost, !sizes)}
                >
                  {t("pair.sizes")}
                </Button>
                {comparison.b.by_size && comparison.a.by_size && (
                  <SizeDetails l={comparison.b.by_size} r={comparison.a.by_size} a={a} b={b} />
                )}
              </div>
            )}
            <details>
              <summary className="cursor-pointer text-action">{t("pair.detail")}</summary>
              <ComparisonView comparison={{ ...comparison }} />
            </details>
          </div>
        </>
      )}
    </section>
  );
}
