import { useZoomHistory } from "@/lib/zoomHistory";
import { MARK_STYLE } from "@/lib/judged";
// One figure (the server's figures.py) drawn as its chart: the values made from the records, the
// axes named by the dictionary's keys the server gives. A figure that cannot be made says why.
// The basic figures of a tab (definition 10: the right's ②) are read together.
import { useState } from "react";
import type { Shown as ShownSet } from "@/api/types";
import ExperimentChart from "@/components/ExperimentChart";
import { Button } from "@/components/ui/button";
import { t, when } from "@/i18n";
import { smooth } from "@/lib/chart";
import { errorText } from "@/lib/errorText";
import {
  aboutTexts,
  axisWords,
  figureTitle,
  fitImagesText,
  type ModelAbout,
  untrainedText,
  useTaskAxes,
} from "@/lib/figures";
import { go } from "@/lib/route";
import type { ThresholdFigure } from "@/lib/thresholds";
import { Thresholds } from "./Thresholds";
import { SampleGrid } from "./PlanSamples";
import { ProgramView } from "./ProgramView";
import type { Program } from "@/lib/program";
import { useApi } from "@/lib/useApi";
import { textOf } from "@/lib/values";
import {
  BarChart,
  type GridBox,
  Heatmap,
  ImageGrid,
  MAX_SERIES,
  seriesColor,
  TrialMap,
} from "@/components/charts";
import {
  type Ahead,
  type MapSeries,
  type Outcome,
  OUTCOME_MARK,
  type Replan,
  replanTexts,
} from "@/lib/map";
import type { ImageFigure } from "@/lib/judged";
import { ExpectedImages } from "./ExpectedImages";
import type { Layer, Structure } from "@/lib/network";
import { NetworkView } from "./NetworkView";
import { JudgedDialog, JudgedImage } from "./JudgedImage";
import { TrialLearning } from "./TrialLearning";
import type { LearningFigure } from "@/lib/proposalReview";
import { ClassTable, TrainingFigure, UsageFigure } from "./TrainingFigures";

type Values = Record<string, unknown>;
interface Axis {
  key: string;
  values: Record<string, string | number | null>;
}
interface Point {
  x?: number | string;
  /** The curve's points: epochs, beside x (the share of the run's training). */
  epoch?: number | null;
  y: number;
}
interface Series {
  key: string;
  x?: number;
  mean?: number;
  points: Point[];
}
interface Shown {
  sha: string;
  caption: {
    actual?: string;
    predicted?: string;
    confidence?: number;
    /** A reading's mistake (definition 18): the values not read and those read but not there. */
    missed?: string;
    extra?: string;
    group?: number;
    split?: string;
    with_test?: boolean;
  };
  size?: [number, number];
  boxes?: GridBox[];
}

function axisText(axis: Axis | undefined): string {
  if (!axis) return "";
  const values = Object.fromEntries(
    Object.entries(axis.values).map(([k, v]) => [k, v ?? t("plan.none")]),
  );
  return t(axis.key, values);
}

/** A series' name: a trial's number, a split, or a curve of the checkpoints. */
function seriesLabel(figure: string, key: string): string {
  if (figure === "data_classes" || figure === "data_box_sizes" || figure === "data_box_aspects")
    return t(`snapshot.split.${key}`);
  if (figure === "trial_pr") return key;
  if (figure === "trial_box_errors") return t("figure.series.boxes");
  if (figure === "trial_fit" || figure === "trial_found" || figure === "trial_by_size")
    return t(`figure.series.${key}`);
  if (figure === "trial_overlaps") return t(`figure.series.overlap.${key}`);
  return t("trial.number", { number: key });
}

const GREY = "color-mix(in srgb, var(--color-muted-foreground) 70%, transparent)";

const count = (n: unknown) => (typeof n === "number" ? n.toLocaleString() : "—");
const ROW_TINT: Record<string, string> = { added: "bg-added", changed: "bg-draft" };

/** A model layer by layer (the evaluation box read it from the model the run wrote): each
 * module's path, class, the shape it gives out and its parameters (with a bar of its share),
 * and against the trial it changes, whether it was added, changed or is the same. */
/** One image's floating-point operations (in M or G), against the base's when it has a count; a
 * run made before they were counted, or one they could not be counted for, says so. */
function flopsText(flops: unknown, baseFlops: unknown, base: number | null): string {
  if (typeof flops !== "number") return t("figure.flops.none");
  const said = (n: number) =>
    n >= 1e9 ? `${(n / 1e9).toFixed(2)} G` : `${(n / 1e6).toFixed(1)} M`;
  if (base === null || typeof baseFlops !== "number")
    return t("figure.flops", { flops: said(flops) });
  return t("figure.flopsAgainst", { flops: said(flops), base, baseFlops: said(baseFlops) });
}

function LayersView({ figure, experimentId }: { figure: Values; experimentId?: string }) {
  const layers = (figure.layers as Layer[]) ?? [];
  const gone = (figure.gone as Layer[]) ?? [];
  const base = typeof figure.base === "number" ? figure.base : null;
  const largest = Math.max(1, ...layers.map((l) => l.params));
  const params = Number(figure.params);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="m-0 text-small">
        {base === null
          ? t("figure.params", { params: count(params) })
          : t("figure.paramsAgainst", {
              params: count(params),
              base,
              baseParams: count(figure.base_params),
              diff: `${params >= Number(figure.base_params) ? "+" : ""}${count(params - Number(figure.base_params))}`,
            })}
        {Number(figure.other_params) > 0 &&
          ` ${t("figure.otherParams", { n: count(figure.other_params) })}`}
      </p>
      <p className="m-0 text-small">{flopsText(figure.flops, figure.base_flops, base)}</p>
      <div className="max-h-[480px] overflow-auto">
        <table className="w-full border-collapse text-small">
          <thead>
            <tr className="text-left text-muted-foreground">
              <th className="px-1.5 py-1 font-normal">#</th>
              <th className="px-1.5 py-1 font-normal">{t("figure.layer.path")}</th>
              <th className="px-1.5 py-1 font-normal">{t("figure.layer.kind")}</th>
              <th className="px-1.5 py-1 font-normal">{t("figure.layer.out")}</th>
              <th className="px-1.5 py-1 text-right font-normal">{t("figure.layer.params")}</th>
              {base !== null && (
                <th className="px-1.5 py-1 font-normal">{t("figure.layer.change", { base })}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {layers.map((layer) => (
              <tr
                key={layer.path}
                className={`border-t border-line ${ROW_TINT[layer.change ?? ""] ?? ""}`}
              >
                <td
                  className="px-1.5 py-1 tabular-nums text-muted-foreground"
                  data-layer-number={layer.position}
                >
                  {layer.position ?? "—"}
                </td>
                <td className="px-1.5 py-1 font-mono [overflow-wrap:anywhere]">
                  {experimentId && figure.module !== layer.path ? (
                    <button
                      type="button"
                      className="cursor-pointer text-left text-action hover:underline"
                      onClick={() =>
                        go({
                          screen: "objects",
                          type: "figure",
                          experimentId,
                          id: null,
                          title: "",
                          where: {
                            name: "trial_structure",
                            trial: Number(figure.trial),
                            module: layer.path,
                          },
                        })
                      }
                    >
                      {layer.path}
                    </button>
                  ) : (
                    layer.path
                  )}
                </td>
                <td className="px-1.5 py-1">{layer.kind}</td>
                <td className="px-1.5 py-1 tabular-nums">{(layer.out ?? []).join(" × ")}</td>
                <td className="px-1.5 py-1 text-right tabular-nums">
                  <span className="inline-flex items-center justify-end gap-2">
                    <span
                      className="inline-block h-2 rounded-sm"
                      style={{
                        width: `${Math.max(layer.params ? 2 : 0, (layer.params / largest) * 80)}px`,
                        background: seriesColor(0),
                      }}
                    />
                    {count(layer.params)}
                  </span>
                </td>
                {base !== null && (
                  <td className="px-1.5 py-1">{t(`figure.change.${layer.change}`)}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {gone.length > 0 && (
        <p className="m-0 text-small">
          {t("figure.gone", {
            base: base ?? "",
            layers: gone
              .map((l) => `${l.path} (${l.kind}, ${count(l.params)})`)
              .join(t("text.list")),
          })}
        </p>
      )}
    </div>
  );
}


function CurveChart({ figure, title }: { figure: Values; title: string }) {
  const [axis, setAxis] = useState<"progress" | "epoch">("progress");
  const progress = figure.x as Axis;
  const epochs = (figure.x_epoch as Axis | null) ?? null;
  const chosen = Number(figure.chosen);
  const latest = Number(figure.latest);
  const rank = (n: number) => (n === chosen ? 2 : n === latest ? 1 : 0);
  const lines = ((figure.series as Series[]) ?? [])
    .map((s) => {
      const n = Number(s.key);
      const smoothed = smooth(s.points.map((p) => p.y));
      return {
        trial: n,
        name:
          n === chosen
            ? t("figure.trialChosen", { number: n })
            : n === latest
              ? t("figure.trialLatest", { number: n })
              : t("trial.number", { number: n }),
        color: [GREY, seriesColor(1), seriesColor(0)][rank(n)],
        points: s.points.map((p, k) => ({
          x: axis === "epoch" ? Number(p.epoch) : Number(p.x),
          y: smoothed[k],
        })),
      };
    })
    .sort((a, b) => rank(a.trial) - rank(b.trial) || a.trial - b.trial);
  const xAxis = axis === "epoch" && epochs ? epochs : progress;
  return (
    <div className="flex flex-col gap-1.5">
      {epochs && (
        <div className="flex flex-wrap items-center gap-1.5 text-small">
          <span className="text-muted-foreground">{t("figure.xAxis")}</span>
          {(["progress", "epoch"] as const).map((a) => (
            <Button
              key={a}
              size="small"
              aria-pressed={axis === a}
              className="aria-[pressed=true]:border-action aria-[pressed=true]:text-selected-ink"
              onClick={() => setAxis(a)}
            >
              {axisText(a === "epoch" ? epochs : progress)}
            </Button>
          ))}
        </div>
      )}
      <ExperimentChart
        // Opened afresh on each axis: a range picked on one means nothing on the other.
        key={axis}
        title={title}
        xLabel={axisText(xAxis)}
        yLabel={t("figure.axis.lossSmooth")}
        series={lines}
      />
    </div>
  );
}

function caption(figure: string, shown: Shown): string {
  const c = shown.caption;
  if (figure === "data_same_look")
    return t(c.with_test ? "sameLook.captionTest" : "sameLook.caption", {
      group: textOf(c.group),
      split: t(`snapshot.split.${textOf(c.split)}`),
      label: textOf(c.actual),
    });
  if (figure === "trial_mistakes" && (c.missed !== undefined || c.extra !== undefined))
    return t("figure.misread", { missed: c.missed || "—", extra: c.extra || "—" });
  if (figure === "trial_mistakes" || figure === "data_suspects")
    return t("figure.mistake", {
      actual: textOf(c.actual),
      predicted: textOf(c.predicted),
      confidence: typeof c.confidence === "number" ? c.confidence.toFixed(2) : "—",
    });
  return textOf(c.actual);
}

interface ModelRow {
  trial: number;
  base: number | null;
  model: Record<string, string | number | boolean | null> | null;
  changed: string[] | null;
  outside: string[] | null;
}


function ModelsTable({ figure }: { figure: Values }) {
  const items = (figure.items as string[]) ?? [];
  const rows = (figure.rows as ModelRow[]) ?? [];
  const cell = "px-2.5 py-1.5 align-top";
  return (
    <div className="flex flex-col gap-1.5 overflow-x-auto">
      <table className="w-full border-collapse text-small">
        <thead>
          <tr className="border-b border-line text-left text-muted-foreground">
            <th className={cell}>{t("object.trial")}</th>
            <th className={cell}>{t("trial.changedFrom")}</th>
            {items.map((item) => (
              <th key={item} className={cell}>
                {t(`plan.changeable.${item}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.trial} className="border-b border-line">
              <td className={cell}>{t("trial.number", { number: row.trial })}</td>
              <td className={cell}>
                {row.base === null ? "—" : t("trial.number", { number: row.base })}
              </td>
              {items.map((item) => {
                const value = row.model?.[item];
                const changed = row.changed?.includes(item);
                const outside = row.outside?.includes(item);
                return (
                  <td
                    key={item}
                    className={`${cell} ${changed ? "bg-added font-semibold" : ""} ${outside ? "text-failed" : ""}`}
                    title={
                      outside ? t("models.outside") : changed ? t("models.changed") : undefined
                    }
                  >
                    {row.model === null
                      ? t("models.noRecords")
                      : value === null || value === undefined || value === ""
                        ? t("models.unsaid")
                        : String(value)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 text-xs text-muted-foreground">{t("models.legend")}</p>
    </div>
  );
}

/** What the boxes on a figure's images are, even when there is one kind (a legend is for two
 * series or more; a box's meaning is not in the title). Nothing when no image has boxes. */
function BoxLegend({ images }: { images: { boxes?: GridBox[] }[] }) {
  if (!images.some((image) => image.boxes)) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-ink">
      {(["true", "predicted"] as const)
        .filter((kind) => images.some((image) => image.boxes?.some((b) => b.kind === kind)))
        .map((kind) => (
          <li key={kind} className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-4 rounded-sm border-2"
              style={{
                borderColor: seriesColor(kind === "true" ? 0 : 1),
                borderStyle: kind === "true" ? "solid" : "dashed",
              }}
            />
            {t(
              images.some((image) => image.boxes?.some((b) => b.kind === kind && b.mask))
                ? `figure.box.${kind}Region`
                : `figure.box.${kind}`,
            )}
          </li>
        ))}
    </ul>
  );
}

/** A figure's images: how many of how many, what the boxes are, and the images. */
function FigureImages({
  experimentId,
  name,
  figure,
  onOpen,
}: {
  experimentId: string;
  name: string;
  figure: Values;
  onOpen?: (index: number) => void;
}) {
  const images = (figure.images as Shown[]) ?? [];
  const from = Number(figure.start ?? 0);
  return (
    <div className="flex flex-col gap-1.5">
      {typeof figure.total === "number" && (
        <span className="text-xs text-muted-foreground">
          {t(`figure.mistakesShown.${textOf(figure.order)}`, {
            from: images.length ? from + 1 : 0,
            to: from + images.length,
            total: figure.total,
          })}
        </span>
      )}
      {typeof figure.count_score === "number" && (
        <span className="text-xs">{t("change.threshold", { score: figure.count_score })}</span>
      )}
      <BoxLegend images={images} />
      <ImageGrid
        images={images.map((image) => ({
          key: image.sha,
          // Twice the grid's cell, for a sharp image on a dense screen.
          src: `/v1/experiments/${experimentId}/images/${image.sha}?width=480`,
          caption: caption(name, image),
          size: image.size,
          boxes: image.boxes,
        }))}
        onOpen={onOpen}
        openLabel={t("judged.open")}
      />
    </div>
  );
}

interface Pair {
  sha: string;
  mse: number;
  input: string;
  output: string;
}

/** A trial's reconstructions (the features task, definition 17): each val_select image beside
 * what the model's reconstruct gave back, with its mean squared error. */
function ReconstructionPairs({ figure }: { figure: Values }) {
  const pairs = (figure.pairs as Pair[] | undefined) ?? [];
  const mean = figure.val_select as { recon_mse: number; recon_psnr: number } | undefined;
  return (
    <div className="flex flex-col gap-1.5">
      {mean && (
        <span className="text-small">
          {t("figure.pairs.mean", {
            mse: mean.recon_mse.toFixed(4),
            psnr: mean.recon_psnr.toFixed(1),
          })}
        </span>
      )}
      <span className="text-xs text-muted-foreground">{t("figure.pairs.about")}</span>
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3 p-0">
        {pairs.map((pair) => (
          <li key={pair.sha} className="flex min-w-0 flex-col gap-1">
            <div className="grid grid-cols-2 gap-1">
              {(["input", "output"] as const).map((side) => (
                <figure key={side} className="m-0 flex flex-col gap-0.5">
                  <img
                    src={pair[side]}
                    alt={t(`figure.pairs.${side}`)}
                    className="aspect-square w-full rounded-sm bg-backdrop object-contain [image-rendering:pixelated]"
                  />
                  <figcaption className="text-xs text-muted-foreground">
                    {t(`figure.pairs.${side}`)}
                  </figcaption>
                </figure>
              ))}
            </div>
            <span className="text-xs">{t("figure.pairs.mse", { mse: pair.mse.toFixed(4) })}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const PAGE = 24; // the wrong images a figure gives (the server's facts.MISTAKES)


function Mistakes({ experimentId, figure }: { experimentId: string; figure: Values }) {
  const axes = useTaskAxes(experimentId);
  const [label, setLabel] = useState<string>("");
  const [size, setSize] = useState<string>("");
  const [start, setStart] = useState(0);
  const [opened, setOpened] = useZoomHistory<number | null>(null);
  const asked = Boolean(label || size || start);
  const query = new URLSearchParams({ name: "trial_mistakes" });
  if (typeof figure.trial === "number") query.set("trial", String(figure.trial));
  if (start) query.set("start", String(start));
  if (label) query.set("label", label);
  if (size) query.set("size", size);
  const found = useApi<{ items: Values[] }>(
    asked ? `/v1/experiments/${experimentId}/objects/figure?${query}` : null,
  );
  const shown = asked ? found.data?.items[0] : figure;
  const total = Number(shown?.total ?? 0);
  const classes = (figure.classes as string[]) ?? [];
  const sizes = (figure.sizes as string[]) ?? [];
  const select = "rounded-md border border-line bg-surface px-2 py-1";
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-small">
        <label className="flex items-center gap-1.5">
          {t("mistakes.byClass", axisWords(axes))}
          <select
            className={select}
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              setStart(0);
            }}
          >
            <option value="">{t("mistakes.all")}</option>
            {classes.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        {sizes.length > 0 && (
          <label className="flex items-center gap-1.5">
            {t("mistakes.bySize")}
            <select
              className={select}
              value={size}
              onChange={(e) => {
                setSize(e.target.value);
                setStart(0);
              }}
            >
              <option value="">{t("mistakes.all")}</option>
              {sizes.map((band) => (
                <option key={band} value={band}>
                  {t(`figure.size.${band}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <Button
          size="small"
          variant="link"
          disabled={start === 0}
          onClick={() => setStart(Math.max(0, start - PAGE))}
        >
          {t("mistakes.before", { count: PAGE })}
        </Button>
        <Button
          size="small"
          variant="link"
          disabled={start + PAGE >= total}
          onClick={() => setStart(start + PAGE)}
        >
          {t("mistakes.after", { count: PAGE })}
        </Button>
      </div>
      {found.error && <p className="m-0 text-failed">{errorText(found.error)}</p>}
      {shown &&
        (shown.missing ? (
          <p className="m-0 text-muted-foreground">{t(`missing.${textOf(shown.missing)}`)}</p>
        ) : (
          <>
            {/* Boxes and regions: an image opens large, its objects judged at any score. */}
            <FigureImages
              experimentId={experimentId}
              name="trial_mistakes"
              figure={shown}
              onOpen={setOpened}
            />
            <JudgedDialog
              experimentId={experimentId}
              trial={Number(shown.trial)}
              shas={((shown.images as Shown[]) ?? []).map((image) => image.sha)}
              start={Number(shown.start ?? 0)}
              total={total}
              at={opened}
              onMove={setOpened}
              onClose={() => setOpened(null)}
            />
          </>
        ))}
    </div>
  );
}

export function FigureView({
  experimentId,
  figure,
  archived = false,
  hideTitle = false,
  modelExample,
  extra,
}: {
  experimentId: string;
  figure: Values;
  archived?: boolean;
  hideTitle?: boolean;
  modelExample?: React.ReactNode;
  extra?: React.ReactNode;
}) {
  const axes = useTaskAxes(experimentId);
  const name = textOf(figure.name);
  const x = figure.x as Axis | undefined;
  const y = figure.y as Axis | undefined;
  const series = (figure.series as Series[] | undefined) ?? [];
  const trial = figure.trial;
  const omitted = series.length > MAX_SERIES;
  const title = figureTitle({ name, trial: typeof trial === "number" ? trial : undefined }, axes);
  let body = null;
  if (figure.missing) {
    body = (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
        {t(`missing.${textOf(figure.missing)}`)}
        {!archived && figure.missing === "no_scored_run" && typeof trial === "number" && (
          <Button
            variant="link"
            size="small"
            onClick={() =>
              go({
                screen: "objects",
                experimentId,
                type: "run",
                where: { trial },
                id: null,
                title: t("trial.runRows", { number: trial }),
              })
            }
          >
            {t("trial.runRows", { number: trial })}
          </Button>
        )}
      </div>
    );
  } else if (figure.draw === "map") {
    const replans = replanTexts((figure.replans as Replan[] | undefined) ?? []);
    body = (
      <div className="flex flex-col gap-1.5">
        <TrialMap
          series={series as unknown as MapSeries[]}
          ahead={(figure.ahead as Ahead[] | undefined) ?? []}
          target={typeof figure.target === "number" ? figure.target : null}
          xLabel={axisText(x)}
          yLabel={axisText(y)}
          meanLabel={t("measure.mean")}
          outcomeText={(outcome) => t(`map.outcome.${outcome}`)}
          bestText={t("map.best")}
        />
        <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-muted-foreground">
          {(Object.keys(OUTCOME_MARK) as Outcome[]).map((outcome) => (
            <li key={outcome}>
              <span style={{ color: OUTCOME_MARK[outcome].color }}>
                {OUTCOME_MARK[outcome].sign}
              </span>{" "}
              {t(`map.outcome.${outcome}`)}
            </li>
          ))}
          <li>{t("map.legend.spread")}</li>
          <li>{t("map.legend.target")}</li>
          <li>{t("map.legend.ahead")}</li>
          <li>{t("map.legend.expected")}</li>
          <li>{t("map.legend.line")}</li>
          <li>{t("map.legend.best")}</li>
        </ul>
        {replans.length > 0 && (
          <section className="flex flex-col gap-0.5">
            <h4 className="m-0 text-small font-semibold">{t("map.replan.title")}</h4>
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-small">
              {replans.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  } else if (name === "trials_training") {
    body = <TrainingFigure figure={figure} />;
  } else if (name === "trials_usage") {
    body = <UsageFigure figure={figure} />;
  } else if (name === "trials_by_class") {
    body = <ClassTable figure={figure} axes={axes} />;
  } else if (figure.draw === "table" && name === "trials_models") {
    body = <ModelsTable figure={figure} />;
  } else if (name === "trial_thresholds") {
    body = (
      <Thresholds
        experimentId={experimentId}
        figure={figure as unknown as ThresholdFigure}
        archived={archived}
      />
    );
  } else if (name === "trials_curve") {
    body = figure.observation ? (
      <TrialLearning
        experimentId={experimentId}
        figure={figure as unknown as LearningFigure}
        archived={archived}
      />
    ) : (
      <CurveChart figure={figure} title={title} />
    );
  } else if (figure.draw === "lines") {
    const measured = name === "trial_fit" ? fitImagesText(figure.images) : null;
    body = (
      <div className="flex flex-col gap-1">
        <ExperimentChart
          title={title}
          series={series.slice(0, MAX_SERIES).map((s, i) => ({
            name: seriesLabel(name, s.key),
            color: seriesColor(i),
            points: s.points.map((p) => ({ x: Number(p.x), y: p.y })),
          }))}
          xLabel={axisText(x)}
          yLabel={axisText(y)}
          percentage={name === "trial_fit"}
        />
        {measured && <p className="m-0 text-xs">{measured}</p>}
      </div>
    );
  } else if (figure.draw === "bars") {
    // A size band is said in words; a class by its own name.
    const said = (c: string) =>
      name === "trial_by_size"
        ? t(`figure.size.${c}`)
        : name === "trial_box_errors"
          ? t(`figure.errorKind.${c}`)
          : c;
    const categories = ((figure.categories as string[]) ?? []).map(said);
    const shares = figure.missed_share as Record<string, number | null> | undefined;
    body = (
      <div className="flex flex-col gap-1">
        <BarChart
          categories={categories}
          series={series.map((s) => ({
            key: s.key,
            label: seriesLabel(name, s.key),
            color:
              name === "trial_found" || name === "trial_by_size"
                ? s.key === "found"
                  ? MARK_STYLE.hit.color
                  : s.key === "missed"
                    ? MARK_STYLE.missed.color
                    : s.key === "extra"
                      ? MARK_STYLE.wrong.color
                      : undefined
                : undefined,
            values: Object.fromEntries(s.points.map((p) => [said(String(p.x)), p.y])),
          }))}
          xLabel={axisText(x)}
          yLabel={axisText(y)}
          yDomain={name === "trial_by_class" ? [0, 1] : undefined}
        />
        {name === "trial_overlaps" && (
          <p className="m-0 text-xs">
            {t("overlaps.note", {
              iou: Number(figure.iou).toFixed(2),
              score: Number(figure.count_score).toFixed(2),
            })}
          </p>
        )}
        {shares && (
          <p className="m-0 text-xs">
            {t("bySize.missedShare", {
              shares: Object.entries(shares)
                .map(([band, share]) =>
                  t("bySize.share", {
                    band: t(`figure.size.${band}`),
                    share: share === null ? t("bySize.noBox") : `${Math.round(share * 100)}%`,
                  }),
                )
                .join(t("text.list")),
            })}
          </p>
        )}
      </div>
    );
  } else if (figure.draw === "matrix") {
    body = (
      <Heatmap
        labels={(figure.classes as string[]) ?? []}
        cells={(figure.cells as number[][]) ?? []}
        xLabel={axisText(x)}
        yLabel={axisText(y)}
      />
    );
  } else if (figure.draw === "layers") {
    body = (
      <div className="flex flex-col gap-2">
        <NetworkView
          experimentId={experimentId}
          key={String(figure.trial)}
          data={figure as unknown as Structure}
          archived={archived}
          example={modelExample}
        />
        <details>
          <summary className="cursor-pointer text-small text-action">{t("net.table")}</summary>
          {Boolean(figure.about) && (
            <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-small">
              {aboutTexts(figure.about as ModelAbout).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          <LayersView figure={figure} experimentId={archived ? undefined : experimentId} />
        </details>
      </div>
    );
  } else if (figure.draw === "diff") {
    body = (
      <ProgramView
        experimentId={experimentId}
        data={figure as unknown as Program}
        archived={archived}
      />
    );
  } else if (figure.draw === "image") {
    body = (
      <JudgedImage
        key={textOf(figure.sha)}
        experimentId={experimentId}
        figure={figure as unknown as ImageFigure}
      />
    );
  } else if (figure.draw === "expected") {
    body = <ExpectedImages experimentId={experimentId} figure={figure} />;
  } else if (name === "plan_samples" || name === "data_samples") {
    body = (
      <SampleGrid
        experimentId={experimentId}
        figure={figure}
        archived={archived}
        legend={<BoxLegend images={(figure.images as Shown[]) ?? []} />}
      />
    );
  } else if (figure.draw === "images" && name === "trial_mistakes" && !archived) {
    body = <Mistakes experimentId={experimentId} figure={figure} />;
  } else if (figure.draw === "images") {
    body = <FigureImages experimentId={experimentId} name={name} figure={figure} />;
  } else if (figure.draw === "pairs") {
    body = <ReconstructionPairs figure={figure} />;
  }
  return (
    <section className="flex flex-col gap-2 rounded-md border border-line bg-surface p-3">
      {!hideTitle && (
        <div className="flex flex-wrap items-center gap-x-2">
          <h3 className="m-0 text-heading">{title}</h3>
          {extra}
        </div>
      )}
      {body}
      {!figure.missing && untrainedText(figure.untrained) && (
        <p className="m-0 text-xs text-muted-foreground">{untrainedText(figure.untrained)}</p>
      )}
      {omitted && (
        <span className="text-xs text-muted-foreground">
          {t("figure.omitted", { shown: MAX_SERIES, total: series.length })}
        </span>
      )}
    </section>
  );
}

interface ShownFigure {
  line: number;
  how: "shown" | "looked";
  agent: string;
  where: ShownSet["where"];
  words: string;
  at: string;
  /** A figure of every trial: the newest trial when it was looked at (it has grown since). */
  as_of_trial?: number;
}

/** The figures shown by question on a tab's axis (definition 10: the right's ③), newest first:
 * each opens on the right. */
export function ShownFigures({ experimentId, axis }: { experimentId: string; axis: string }) {
  const found = useApi<{ figures: ShownFigure[] }>(
    `/v1/experiments/${experimentId}/figures/shown?axis=${axis}`,
  );
  const axes = useTaskAxes(experimentId);
  if (!found.data) return null;
  const figures = found.data.figures;
  if (axis === "data" && !figures.length) return null;
  return (
    <section className="flex flex-col gap-1.5 rounded-md border border-line bg-surface p-3">
      <h3 className="m-0 text-heading">{t("figure.shownTitle")}</h3>
      {figures.length === 0 ? (
        <p className="m-0 text-xs text-muted-foreground">{t("figure.shownNone")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {figures.map((figure) => (
            <li key={figure.line} className="flex flex-wrap items-baseline gap-x-2 text-body">
              <Button
                variant="link"
                size="small"
                className="min-w-0 whitespace-normal text-left [overflow-wrap:anywhere]"
                onClick={() =>
                  go({
                    screen: "objects",
                    experimentId,
                    type: "figure",
                    where: figure.where,
                    id: null,
                    title: figureTitle(figure.where, axes),
                  })
                }
              >
                {figureTitle(figure.where, axes)}
              </Button>
              <span className="[overflow-wrap:anywhere]">{figure.words}</span>
              {figure.as_of_trial !== undefined && (
                <span className="text-xs text-muted-foreground">
                  {t("figure.asOf", { trial: figure.as_of_trial })}
                </span>
              )}
              <span className="text-xs text-muted-foreground">
                {t(`figure.how.${figure.how}`, { agent: t(`agent.${figure.agent}`) })}
              </span>
              <span className="text-xs text-muted-foreground">{when(figure.at)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Results use the selected trial's figure menu. Other axes keep the shared overview. */
export function BasicFigures({ experimentId, axis }: { experimentId: string; axis: string }) {
  const found = useApi<{ figures: Values[] }>(
    `/v1/experiments/${experimentId}/figures/basic/${axis}`,
  );
  const figures = found.previous ? [] : (found.data?.figures ?? []);
  const samples = figures.find((f) => f.name === "data_samples");
  const rest = figures
    .filter((f) => f !== samples)
    .map((figure) => (
      <FigureView key={textOf(figure.name)} experimentId={experimentId} figure={figure} />
    ));
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {found.error && <p className="m-0 text-failed">{errorText(found.error)}</p>}
      {samples && <FigureView experimentId={experimentId} figure={samples} />}
      <ShownFigures experimentId={experimentId} axis={axis} />
      {samples && rest.length ? (
        <details>
          <summary className="cursor-pointer text-small text-action">{t("data.charts")}</summary>
          <div className="mt-2 flex min-w-0 flex-col gap-3">{rest}</div>
        </details>
      ) : (
        rest
      )}
    </div>
  );
}
