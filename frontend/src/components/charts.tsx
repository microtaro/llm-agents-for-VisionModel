import { t } from "@/i18n";
import { MARK_STYLE, type Mark } from "@/lib/judged";
import { categoryTicks, metricRange } from "@/lib/chart";
import {
  type Ahead,
  aheadOf,
  EXPECTED_SIGN,
  mapOf,
  type MapSeries,
  type Outcome,
  OUTCOME_MARK,
  targetsOf,
} from "@/lib/map";
import { type ReactNode, useId } from "react";

const W = 640;
const H = 280;
// Room above the plot for the vertical axis's name.
const M = { top: 30, right: 16, bottom: 44, left: 56 };
const PLOT_W = W - M.left - M.right;
const PLOT_H = H - M.top - M.bottom;
export const MAX_SERIES = 8;

export function seriesColor(index: number): string {
  return `var(--chart-${index + 1})`;
}

function ticks(lo: number, hi: number, count = 5): number[] {
  if (hi <= lo) return [lo];
  const step = (hi - lo) / count;
  const nice = 10 ** Math.floor(Math.log10(step));
  const unit = [1, 2, 5, 10].map((m) => m * nice).find((u) => u >= step) ?? step;
  const out = [];
  for (let v = Math.ceil(lo / unit) * unit; v <= hi + unit * 1e-9; v += unit) {
    out.push(Number(v.toFixed(10)));
  }
  return out;
}

/** The y range from 0 (or below) up to the first round tick at or above the largest value, so
 * no mark reaches past the last gridline. */
function upTo(lo: number, hi: number): [number, number] {
  const top = ticks(lo, hi);
  const unit = top.length > 1 ? top[1] - top[0] : hi - lo || 1;
  const last = top[top.length - 1] ?? hi;
  return [lo, last >= hi ? last : last + unit];
}

function label(value: number): string {
  if (Math.abs(value) >= 1000) return value.toFixed(0);
  return Number(value.toPrecision(3)).toString();
}

/** The plot's frame: the grid on y, both axes' names, and the y ticks. */
function Frame({
  xLabel,
  yLabel,
  y,
  yTicks,
  children,
  xTicks,
  below = 0,
}: {
  xLabel: string;
  yLabel: string;
  y: (v: number) => number;
  yTicks: number[];
  children: ReactNode;
  xTicks: ReactNode;
  /** Room added under the plot for names turned there (the horizontal axis's name goes below). */
  below?: number;
}) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H + below}`}
      className="h-auto w-full max-w-[720px]"
      role="img"
      aria-label={`${yLabel} / ${xLabel}`}
    >
      {yTicks.map((v) => (
        <g key={v}>
          <line
            x1={M.left}
            x2={W - M.right}
            y1={y(v)}
            y2={y(v)}
            stroke="var(--line)"
            strokeWidth={1}
            opacity={0.6}
          />
          <text
            x={M.left - 6}
            y={y(v)}
            textAnchor="end"
            dominantBaseline="middle"
            fontSize={11}
            fill="var(--muted)"
          >
            {label(v)}
          </text>
        </g>
      ))}
      <line
        x1={M.left}
        x2={W - M.right}
        y1={M.top + PLOT_H}
        y2={M.top + PLOT_H}
        stroke="var(--muted)"
        strokeWidth={1}
      />
      {xTicks}
      {children}
      <text
        x={M.left + PLOT_W / 2}
        y={H + below - 6}
        textAnchor="middle"
        fontSize={12}
        fill="var(--ink)"
      >
        {xLabel}
      </text>
      <text x={4} y={14} fontSize={12} fill="var(--ink)">
        {yLabel}
      </text>
    </svg>
  );
}

export interface LegendItem {
  key: string;
  label: string;
  color: string;
}

export function Legend({ items }: { items: LegendItem[] }) {
  if (items.length < 2) return null;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs text-ink">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-sm" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export interface BarSeries {
  color?: string;
  key: string;
  label: string;
  values: Record<string, number>;
}

/** Bars side by side for each category (classes), one per series. */
export function BarChart({
  categories,
  series,
  xLabel,
  yLabel,
  yDomain,
}: {
  categories: string[];
  series: BarSeries[];
  xLabel: string;
  yLabel: string;
  yDomain?: [number, number];
}) {
  const shown = series.slice(0, MAX_SERIES);
  const ys = shown.flatMap((s) => Object.values(s.values));
  const [yLo, yHi] = yDomain ?? upTo(0, Math.max(...ys, 1e-9));
  const y = (v: number) => M.top + PLOT_H - ((v - yLo) / (yHi - yLo || 1)) * PLOT_H;
  const band = PLOT_W / Math.max(categories.length, 1);
  const bar = Math.min(28, Math.max(2, (band * 0.8) / Math.max(shown.length, 1) - 2));
  const group = shown.length * (bar + 2) - 2;
  const fontSize = categories.length > 8 ? 9 : 11;
  const placed = categoryTicks(categories, band, fontSize);
  const top = M.top + PLOT_H + (placed.turned ? 8 : 16);
  const xTicks = categories.map((c, i) => {
    const name = placed.names[i];
    if (name === null) return null;
    const x = M.left + band * (i + 0.5);
    return (
      <text
        key={c}
        x={placed.turned ? undefined : x}
        y={placed.turned ? undefined : top}
        transform={placed.turned ? `translate(${x} ${top}) rotate(-45)` : undefined}
        textAnchor={placed.turned ? "end" : "middle"}
        dominantBaseline={placed.turned ? "middle" : undefined}
        fontSize={fontSize}
        fill="var(--muted)"
      >
        {name !== c && <title>{c}</title>}
        {name}
      </text>
    );
  });
  // The axis's name goes under the turned names.
  const below = Math.max(0, top + placed.room + 18 - (H - 6));
  return (
    <div className="flex flex-col gap-1.5">
      <Legend
        items={shown.map((s, i) => ({
          key: s.key,
          label: s.label,
          color: s.color ?? seriesColor(i),
        }))}
      />
      <Frame
        xLabel={xLabel}
        yLabel={yLabel}
        y={y}
        yTicks={ticks(yLo, yHi)}
        xTicks={xTicks}
        below={below}
      >
        {categories.map((c, i) =>
          shown.map((s, k) => {
            const v = s.values[c];
            if (v === undefined) return null;
            const left = M.left + band * (i + 0.5) - group / 2 + k * (bar + 2);
            return (
              <rect
                key={`${c}-${s.key}`}
                x={left}
                y={y(v)}
                width={bar}
                height={Math.max(0, M.top + PLOT_H - y(v))}
                rx={2}
                fill={s.color ?? seriesColor(k)}
              >
                <title>{`${s.label} · ${c}: ${label(v)}`}</title>
              </rect>
            );
          }),
        )}
      </Frame>
    </div>
  );
}

/** The experiment's map (lib/map): each trial in the order it was written, its runs as dots and
 * their mean as a short line, a dashed line from the trial it changes, its outcome's sign under
 * its name (a trial with no score has only the sign), and the best one ringed. */
export function TrialMap({
  series,
  ahead = [],
  target = null,
  xLabel,
  yLabel,
  meanLabel,
  outcomeText,
  bestText,
}: {
  series: MapSeries[];

  ahead?: Ahead[];
  /** The plan's target now. */
  target?: number | null;
  xLabel: string;
  yLabel: string;
  meanLabel: string;
  outcomeText: (outcome: Outcome) => string;
  bestText: string;
}) {
  const { trials, lines } = mapOf(series);
  const { marks, places } = aheadOf(trials, ahead);
  const targets = targetsOf(trials, places, target);
  const ys = [
    ...trials.flatMap((tr) => tr.values),
    ...marks.map((m) => m.expected),
    ...targets.filter((v): v is number => v !== null),
  ];
  const [lo, hi] = metricRange(ys.length ? ys : [0, 1]);
  const y = (v: number) => M.top + PLOT_H - ((v - lo) / (hi - lo || 1)) * PLOT_H;
  const band = PLOT_W / Math.max(places, 1);
  const cx = (at: number) => M.left + band * (at + 0.5);
  const meanOf = new Map(trials.map((tr) => [tr.at, tr.mean]));
  const xTicks = [
    ...trials.map((tr) => (
      <text
        key={tr.trial}
        x={cx(tr.at)}
        y={M.top + PLOT_H + 16}
        textAnchor="middle"
        fontSize={11}
        fill="var(--muted)"
      >
        <title>
          {`${t("trial.number", { number: tr.trial })}: ${outcomeText(tr.outcome)}${
            tr.expected ? ` (${t(`map.expected.${tr.expected}`)})` : ""
          }`}
        </title>
        {places <= 12 ? t("trial.number", { number: tr.trial }) : tr.trial}
        {tr.expected && (
          <tspan dx={3} fill="var(--muted)">
            {EXPECTED_SIGN[tr.expected]}
          </tspan>
        )}
        <tspan dx={tr.expected ? 1 : 3} fill={OUTCOME_MARK[tr.outcome].color}>
          {OUTCOME_MARK[tr.outcome].sign}
        </tspan>
      </text>
    )),
    // The places of the plan ahead: the thought each holds.
    ...marks
      .filter((m) => m.at >= trials.length)
      .map((m) => (
        <text
          key={`ahead-${m.thought}`}
          x={cx(m.at)}
          y={M.top + PLOT_H + 16}
          textAnchor="middle"
          fontSize={11}
          fill="var(--muted)"
        >
          {t("map.ahead.label", { thought: m.thought })}
        </text>
      )),
  ];
  return (
    <Frame xLabel={xLabel} yLabel={yLabel} y={y} yTicks={ticks(lo, hi)} xTicks={xTicks}>
      {/* The target at each place: one dashed step across its band, its value at each change. */}
      {targets.map((v, at) =>
        v === null ? null : (
          <g key={`target-${at}`}>
            <line
              x1={M.left + band * at}
              x2={M.left + band * (at + 1)}
              y1={y(v)}
              y2={y(v)}
              stroke="var(--processing)"
              strokeWidth={2}
              strokeDasharray="6 4"
            >
              <title>{t("map.target", { value: label(v) })}</title>
            </line>
            {(at === 0 || targets[at - 1] !== v) && (
              <text x={M.left + band * at + 4} y={y(v) - 5} fontSize={11} fill="var(--processing)">
                {t("map.target", { value: label(v) })}
              </text>
            )}
          </g>
        ),
      )}
      {lines.map((line) => (
        <line
          key={`${line.from}-${line.to}`}
          x1={cx(line.from)}
          x2={cx(line.to)}
          y1={y(meanOf.get(line.from) as number)}
          y2={y(meanOf.get(line.to) as number)}
          stroke="var(--muted)"
          strokeWidth={1}
          strokeDasharray="3 3"
        />
      ))}
      {trials.map((tr) =>
        tr.mean === null ? null : (
          <g key={tr.trial}>
            {tr.best && (
              <circle
                cx={cx(tr.at)}
                cy={y(tr.mean)}
                r={11}
                fill="none"
                stroke="var(--action)"
                strokeWidth={2}
              >
                <title>{bestText}</title>
              </circle>
            )}
            {}
            {tr.values.length > 1 && (
              <line
                x1={cx(tr.at)}
                x2={cx(tr.at)}
                y1={y(Math.min(...tr.values))}
                y2={y(Math.max(...tr.values))}
                stroke="var(--ink)"
                strokeWidth={1.5}
              />
            )}
            <circle
              cx={cx(tr.at)}
              cy={y(tr.mean)}
              r={5}
              fill={seriesColor(0)}
              stroke="var(--surface)"
              strokeWidth={2}
            >
              <title>
                {[
                  `${t("trial.number", { number: tr.trial })} ${meanLabel}: ${label(tr.mean)}`,
                  ...tr.values.map((v, j) => `${j + 1}: ${label(v)}`),
                ].join("\n")}
              </title>
            </circle>
          </g>
        ),
      )}
      {/* The plan ahead: what each thought not checked yet expects, faint and hollow. */}
      {marks.map((m) => (
        <g key={`ahead-mark-${m.thought}`}>
          <circle
            cx={cx(m.at) + (m.at < trials.length ? 12 : 0)}
            cy={y(m.expected)}
            r={5}
            fill="none"
            stroke="var(--muted)"
            strokeWidth={1.5}
            strokeDasharray="2 2"
          >
            <title>
              {t("map.ahead", {
                thought: m.thought,
                expected: label(m.expected),
                hypothesis: m.hypothesis,
              })}
            </title>
          </circle>
        </g>
      ))}
    </Frame>
  );
}

/** A matrix of counts in one hue, light to dark (the confusion matrix): rows on y, columns on
 * x; each cell's count is written in it and said on hover. */
export function Heatmap({
  labels,
  cells,
  xLabel,
  yLabel,
}: {
  labels: string[];
  cells: number[][];
  xLabel: string;
  yLabel: string;
}) {
  const n = labels.length;
  const size = 28;
  const left = 96;
  const top = 28;
  // Room on the right for the last columns' names, turned 45°.
  const width = left + n * size + 56;
  const height = top + n * size + 72;
  const largest = Math.max(1, ...cells.flat());
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full max-w-[520px]"
      role="img"
      aria-label={`${yLabel} / ${xLabel}`}
    >
      {cells.map((row, i) =>
        row.map((v, j) => {
          const share = v / largest;
          return (
            <g key={`${i}-${j}`}>
              <rect
                x={left + j * size}
                y={top + i * size}
                width={size - 2}
                height={size - 2}
                rx={2}
                fill="var(--chart-1)"
                fillOpacity={v ? 0.12 + share * 0.88 : 0.04}
              >
                <title>{`${labels[i]} → ${labels[j]}: ${v}`}</title>
              </rect>
              {v > 0 && (
                <text
                  x={left + j * size + (size - 2) / 2}
                  y={top + i * size + (size - 2) / 2}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={9}
                  fill={share > 0.55 ? "var(--fill-ink)" : "var(--ink)"}
                  pointerEvents="none"
                >
                  {v}
                </text>
              )}
            </g>
          );
        }),
      )}
      {labels.map((name, i) => (
        <text
          key={`r-${name}`}
          x={left - 6}
          y={top + i * size + (size - 2) / 2}
          textAnchor="end"
          dominantBaseline="middle"
          fontSize={10}
          fill="var(--muted)"
        >
          {name}
        </text>
      ))}
      {labels.map((name, j) => (
        <text
          key={`c-${name}`}
          transform={`translate(${left + j * size + (size - 2) / 2} ${top + n * size + 6}) rotate(45)`}
          fontSize={10}
          fill="var(--muted)"
        >
          {name}
        </text>
      ))}
      <text
        x={left + (n * size) / 2}
        y={height - 4}
        textAnchor="middle"
        fontSize={12}
        fill="var(--ink)"
      >
        {xLabel}
      </text>
      <text x={4} y={14} fontSize={12} fill="var(--ink)">
        {yLabel}
      </text>
    </svg>
  );
}

/** A box drawn on an image, in the image's pixels: a true one or a predicted one; when finding
 * regions, with its region (the box round it and a grey PNG of that part, white the region). */
export interface GridBox {
  mark?: Mark;
  judged?: string;
  box: [number, number, number, number];
  label: string;
  kind: "true" | "predicted";
  score?: number;
  mask?: { box: [number, number, number, number]; src: string } | null;
}

// How much of a region's color is laid over the image: the image stays seen under it.
const REGION_OPACITY = 0.4;

export interface GridImage {
  key: string;
  src: string;
  caption: string;
  /** The image's width and height, when boxes are drawn on it. */
  size?: [number, number];
  boxes?: GridBox[];
  /** What is said of the image under it, before its caption (a plan's sample: what is to come
   * out, a reading's values as a table). */
  detail?: ReactNode;
}

// The true boxes in the first series color, the predicted ones in the second and dashed, so they
// are told apart without the color too; the legend above the grid names them.
const BOX_STYLE = {
  true: { stroke: "var(--chart-1)", dash: undefined },
  predicted: { stroke: "var(--chart-2)", dash: "6 4" },
} as const;

/** One image with its boxes drawn over it, in its own proportions. */
export function BoxedImage({
  image,
  comparison,
  regions,
}: {
  image: GridImage;
  comparison?: boolean;
  regions?: { mask: GridBox["mask"]; fill: string }[];
}) {
  const [width, height] = image.size ?? [1, 1];
  // An SVG mask is named in the page; React's id holds characters a url(#…) does not take.
  const named = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  // A stroke of about 2 screen pixels whatever the image's size (the cell is about 220px).
  const stroke = Math.max(width, height) / (comparison ? 230 : 110);
  const paint = (b: GridBox) =>
    comparison && b.mark ? MARK_STYLE[b.mark].color : BOX_STYLE[b.kind].stroke;
  return (
    <div
      className="relative w-full overflow-hidden rounded-sm bg-backdrop"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <img
        src={image.src}
        alt={image.caption}
        loading="lazy"
        className="absolute inset-0 size-full"
      />
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="absolute inset-0 size-full"
        aria-hidden="true"
      >
        {/* The regions first, painted in their mark's color through their own shape, under the
            boxes' lines. */}
        {(regions ?? (image.boxes ?? []).map((b) => ({ mask: b.mask, fill: paint(b) }))).map(
          (b, i) => {
            if (!b.mask) return null;
            const [x0, y0, x1, y1] = b.mask.box;
            return (
              <g key={`region-${i}`}>
                <mask id={`${named}-${i}`}>
                  <image
                    href={b.mask.src}
                    x={x0}
                    y={y0}
                    width={x1 - x0}
                    height={y1 - y0}
                    preserveAspectRatio="none"
                    style={{ imageRendering: "pixelated" }}
                  />
                </mask>
                <rect
                  x={x0}
                  y={y0}
                  width={x1 - x0}
                  height={y1 - y0}
                  fill={b.fill}
                  fillOpacity={regions ? 0.86 : REGION_OPACITY}
                  mask={`url(#${named}-${i})`}
                />
              </g>
            );
          },
        )}
        {(image.boxes ?? []).map((b, i) =>
          comparison && b.mask ? null : (
            <rect
              key={i}
              x={b.box[0]}
              y={b.box[1]}
              width={Math.max(0, b.box[2] - b.box[0])}
              height={Math.max(0, b.box[3] - b.box[1])}
              fill="none"
              stroke={paint(b)}
              strokeWidth={stroke}
              strokeDasharray={BOX_STYLE[b.kind].dash
                ?.split(" ")
                .map((n) => (Number(n) * stroke) / 2)
                .join(" ")}
            >
              <title>{`${b.label}${b.score !== undefined ? ` ${b.score.toFixed(2)}` : ""}`}</title>
            </rect>
          ),
        )}
      </svg>
    </div>
  );
}

/** Images in a grid, each with its caption under it (the wrong images, a class's samples); images
 * with boxes are larger, the boxes drawn over them. */
export function ImageGrid({
  images,
  onOpen,
  openLabel,
}: {
  images: GridImage[];
  /** When given, each image is a button that opens it large (its index in images). */
  onOpen?: (index: number) => void;
  openLabel?: string;
}) {
  // An image with boxes, or with a detail under it (a table), is given a wider cell.
  const wide = images.some((image) => image.boxes || image.detail);
  return (
    <ul
      className={`m-0 grid list-none gap-2 p-0 ${wide ? "grid-cols-[repeat(auto-fill,minmax(200px,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(96px,1fr))]"}`}
    >
      {images.map((image, index) => (
        <li key={image.key} className="flex flex-col gap-1">
          {image.boxes && onOpen ? (
            <button
              type="button"
              aria-label={openLabel}
              title={openLabel}
              className="block cursor-zoom-in rounded-sm p-0 focus-visible:outline-2 focus-visible:outline-primary"
              onClick={() => onOpen(index)}
            >
              <BoxedImage image={image} />
            </button>
          ) : image.boxes ? (
            <BoxedImage image={image} />
          ) : (
            <img
              src={image.src}
              alt={image.caption}
              loading="lazy"
              className="aspect-square w-full rounded-sm bg-backdrop object-contain [image-rendering:pixelated]"
            />
          )}
          {image.detail}
          <span className="text-note leading-tight text-ink [overflow-wrap:anywhere]">
            {image.caption}
          </span>
        </li>
      ))}
    </ul>
  );
}
