import { useZoomHistory } from "@/lib/zoomHistory";
import { Maximize2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { extent, nearest, type Range, type Series, zoom } from "@/lib/chart";

const LEFT = 48;
const RIGHT = 22;
/** Room above the plot for the vertical axis's name. */
const TOP = 34;
/** How far the pointer moves (px) before a press is a drag, so a click still opens a point. */
const DRAG = 4;

const LINK =
  "inline-flex cursor-pointer items-center gap-1 bg-transparent p-0 text-action underline underline-offset-2";

type Props = {
  title: string;
  series: Series[];
  /** What the horizontal axis measures, with its unit: drawn under the axis. */
  xLabel: string;

  yLabel: string;
  percentage?: boolean;
  onPoint?: (x: number) => void;
  /** Drawn in the large window: taller, and with no "Open large" of its own. */
  large?: boolean;
  /** The part to open on; "Show all" goes to the whole as after a drag. */
  initialRange?: Range;
  /** Where the line means to end on the horizontal axis (a run's planned epochs): the axis runs
   * on to it, and the part not reached yet is shaded, so how far it is shows at once. */
  until?: number;
  /** The point being done now (a run going): marked on the line, with a line down and its words,
   * so the end of the line reads as "now" without being told. */
  now?: { x: number; y: number; label: string };
  /** The values are a metric (0 to 1): the vertical axis fits them (lib/chart metricRange). */
  metric?: boolean;

  marks?: { x: number; label: string }[];
};

export default function ExperimentChart(props: Props) {
  const {
    title,
    series,
    xLabel,
    yLabel,
    percentage = false,
    onPoint,
    large = false,
    initialRange,
    until,
    now,
    metric,
    marks = [],
  } = props;
  const [hidden, setHidden] = useState<string[]>([]);
  const [range, setRange] = useState<Range | null>(initialRange ?? null);
  const [hover, setHover] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; at: number; moved: boolean }>();
  const [open, setOpen] = useZoomHistory<boolean>(false);
  const clip = `chart-clip-${useId().replace(/[^\w-]/g, "")}`;
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const visible = series.filter((s) => !hidden.includes(s.name));
  const hasPoints = series.some((s) => s.points.some((p) => p.y != null && Number.isFinite(p.y)));
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) =>
      setWidth(Math.max(280, entry.contentRect.width)),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPoints]);
  if (!hasPoints)
    return (
      <div className="grid min-h-[150px] place-items-center p-5 text-small text-muted-foreground">
        {t("chart.empty", { title })}
      </div>
    );
  // The large one fills the window it opens in, less its title and the legend under it.
  const height = large ? Math.max(300, window.innerHeight - 280) : 180;
  const bottom = TOP + height;
  const { minX, maxX, minY, maxY } = extent(series, percentage, range, until, metric);
  const x = (n: number) => LEFT + ((n - minX) / (maxX - minX)) * (width - LEFT - RIGHT);
  const y = (n: number) => bottom - ((n - minY) / (maxY - minY)) * height;
  const labelY = (n: number) =>
    percentage
      ? `${Number((n * 100).toFixed(1))}%`
      : n === 0
        ? "0"
        : n < 0.01
          ? n.toExponential(1)
          : n.toFixed(2);
  // A picked range starts between points: its ticks are rounded like the rest unless it is narrow.
  const labelX = (n: number) =>
    Number.isInteger(n) || maxX - minX >= 20 ? Math.round(n).toLocaleString() : n.toFixed(1);
  /** The pointer's place on the horizontal axis, held inside the plot. */
  const dataX = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const at = ((e.clientX - box.left) / box.width) * width;
    const share = Math.min(1, Math.max(0, (at - LEFT) / (width - LEFT - RIGHT)));
    return minX + share * (maxX - minX);
  };
  const near = hover != null && !drag?.moved ? nearest(visible, hover) : [];
  const readoutLeft = hover != null && x(hover) < width - 220;
  return (
    <div className="relative flex flex-col gap-1" ref={container}>
      <svg
        className="block w-full touch-pan-y select-none overflow-visible [&_text]:fill-muted-foreground [&_text]:text-small [&_text]:tabular-nums"
        viewBox={`0 0 ${width} ${bottom + 52}`}
        role={onPoint ? "group" : "img"}
        aria-label={t("chart.label", { title, x: xLabel, y: yLabel })}
        onPointerDown={(e) => {
          if (e.button === 0)
            setDrag({ from: dataX(e), to: dataX(e), at: e.clientX, moved: false });
        }}
        onPointerMove={(e) => {
          setHover(dataX(e));
          if (!drag) return;
          const moved = drag.moved || Math.abs(e.clientX - drag.at) > DRAG;
          // Held only once it is a drag: a held pointer would take the click from a point.
          if (moved && !drag.moved) e.currentTarget.setPointerCapture(e.pointerId);
          setDrag({ ...drag, to: dataX(e), moved });
        }}
        onPointerUp={() => {
          if (drag?.moved) {
            const picked = zoom(visible, drag.from, drag.to);
            if (picked) setRange(picked);
          }
          setDrag(undefined);
        }}
        onPointerCancel={() => setDrag(undefined)}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={() => setRange(null)}
      >
        <defs>
          <clipPath id={clip}>
            <rect x={LEFT - 4} y={TOP - 6} width={width - LEFT - RIGHT + 8} height={height + 12} />
          </clipPath>
        </defs>
        {[0, 1, 2, 3, 4].map((i) => {
          const v = minY + ((maxY - minY) * i) / 4;
          return (
            <g key={i}>
              <line x1={LEFT} x2={width - RIGHT} y1={y(v)} y2={y(v)} className="stroke-line" />
              <text x={LEFT - 9} y={y(v) + 4} textAnchor="end">
                {labelY(v)}
              </text>
            </g>
          );
        })}
        {[0, 1, 2, 3, 4].map((i) => {
          const v = minX + ((maxX - minX) * i) / 4;
          return (
            <text key={i} x={x(v)} y={bottom + 23} textAnchor="middle">
              {labelX(v)}
            </text>
          );
        })}
        <text x={0} y={TOP - 18}>
          {yLabel}
        </text>
        <text x={LEFT + (width - LEFT - RIGHT) / 2} y={bottom + 46} textAnchor="middle">
          {xLabel}
        </text>
        <g clipPath={`url(#${clip})`}>
          {visible.map((s) => {
            let pen = false;
            const path = s.points
              .map((p) => {
                if (p.y == null || !Number.isFinite(p.y)) {
                  pen = false;
                  return "";
                }
                const part = `${pen ? "L" : "M"}${x(p.x)},${y(p.y)}`;
                pen = true;
                return part;
              })
              .join(" ");
            return (
              <g key={s.name}>
                <path
                  d={path}
                  fill="none"
                  stroke={s.color}
                  strokeWidth="2"
                  strokeDasharray={s.dash}
                />
                {s.points
                  .filter((p) => p.y != null && Number.isFinite(p.y))
                  .map((p, i) => (
                    <circle
                      key={i}
                      cx={x(p.x)}
                      cy={y(p.y!)}
                      r={s.points.length > 50 ? 1.4 : 3.5}
                      fill={s.color}
                      className={onPoint ? "cursor-pointer hover:[r:5]" : undefined}
                      tabIndex={onPoint ? 0 : undefined}
                      role={onPoint ? "link" : undefined}
                      aria-label={
                        onPoint
                          ? t("chart.open", { trial: p.x, name: s.name, value: labelY(p.y!) })
                          : undefined
                      }
                      onClick={onPoint ? () => onPoint(p.x) : undefined}
                      onKeyDown={
                        onPoint
                          ? (e) => {
                              if (e.key === "Enter") onPoint(p.x);
                            }
                          : undefined
                      }
                    >
                      <title>
                        {s.name} · {xLabel} {p.x.toLocaleString()} · {labelY(p.y!)}
                      </title>
                    </circle>
                  ))}
              </g>
            );
          })}
        </g>
        {/* Not reached yet: from now to where it means to end. */}
        {now && until != null && until > now.x && (
          <g className="pointer-events-none">
            <rect
              x={x(Math.max(minX, now.x))}
              y={TOP}
              width={Math.max(0, x(Math.min(maxX, until)) - x(Math.max(minX, now.x)))}
              height={height}
              className="fill-track opacity-60"
            />
            <text x={x(Math.min(maxX, until)) - 4} y={TOP + 14} textAnchor="end">
              {t("chart.planEnd")}
            </text>
          </g>
        )}
        {now && now.x >= minX && now.x <= maxX && (
          <g className="pointer-events-none" data-now="">
            <line
              x1={x(now.x)}
              x2={x(now.x)}
              y1={TOP}
              y2={bottom}
              strokeWidth="1.5"
              className="stroke-processing"
            />
            <circle
              cx={x(now.x)}
              cy={y(now.y)}
              r="6"
              className="fill-processing stroke-sheet"
              strokeWidth="2"
            />
            <text
              x={x(now.x) + (x(now.x) < width - 200 ? 10 : -10)}
              y={Math.max(TOP + 12, y(now.y) - 12)}
              textAnchor={x(now.x) < width - 200 ? "start" : "end"}
              className="font-semibold"
              style={{ fill: "var(--processing-ink)" }}
            >
              {now.label}
            </text>
          </g>
        )}
        {marks.map((mark, i) =>
          mark.x >= minX && mark.x <= maxX ? (
            <g key={`${mark.x}-${i}`} className="pointer-events-none" data-mark="">
              <line
                x1={x(mark.x)}
                x2={x(mark.x)}
                y1={TOP}
                y2={bottom}
                strokeDasharray="4 3"
                strokeWidth="1.5"
                className="stroke-action"
              />
              <circle cx={x(mark.x)} cy={TOP - 8} r="8" className="fill-action" />
              <text
                x={x(mark.x)}
                y={TOP - 4}
                textAnchor="middle"
                className="font-semibold"
                style={{ fill: "var(--action-ink)" }}
              >
                {i + 1}
              </text>
            </g>
          ) : null,
        )}
        {near.length > 0 && (
          <line
            x1={x(near[0].x)}
            x2={x(near[0].x)}
            y1={TOP}
            y2={bottom}
            strokeDasharray="3 3"
            className="pointer-events-none stroke-muted-foreground"
          />
        )}
        {drag?.moved && (
          <rect
            x={x(Math.min(drag.from, drag.to))}
            y={TOP}
            width={Math.abs(x(drag.to) - x(drag.from))}
            height={height}
            className="pointer-events-none fill-action/15 stroke-action"
          />
        )}
      </svg>
      {near.length > 0 && (
        <div
          className="pointer-events-none absolute z-10 flex min-w-36 flex-col gap-0.5 rounded-sm border border-line bg-sheet px-2 py-1 text-small shadow-sm"
          style={
            readoutLeft
              ? { left: x(near[0].x) + 12, top: TOP }
              : { right: width - x(near[0].x) + 12, top: TOP }
          }
        >
          <span className="text-muted-foreground">
            {xLabel} {labelX(near[0].x)}
          </span>
          {near.map((p) => (
            <span key={p.name} className="flex items-center gap-1.5">
              <svg className="h-2.5 w-4 shrink-0" viewBox="0 0 16 10" aria-hidden="true">
                <line
                  x1="0"
                  y1="5"
                  x2="16"
                  y2="5"
                  stroke={p.color}
                  strokeWidth="2"
                  strokeDasharray={p.dash}
                />
              </svg>
              {p.name}
              <span className="ml-auto pl-3 tabular-nums">{labelY(p.y)}</span>
            </span>
          ))}
          {/* How to look closer, said only where the pointer is (not under every chart). */}
          <span className="text-note text-muted-foreground">
            {t(range ? "chart.backHint" : "chart.dragHint")}
          </span>
        </div>
      )}
      {marks.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-0.5 p-0 text-small">
          {marks.map((mark, i) => (
            <li key={`${mark.x}-${i}`} className="flex gap-1.5">
              <span className="font-semibold text-action">{i + 1}</span>
              <span className="tabular-nums text-muted-foreground">
                {xLabel} {labelX(mark.x)}
              </span>
              <span>{mark.label}</span>
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-note text-muted-foreground">
        {series
          .filter((s) => s.points.some((p) => p.y != null))
          .map((s) => (
            <button
              type="button"
              key={s.name}
              aria-pressed={!hidden.includes(s.name)}
              className="inline-flex cursor-pointer items-center gap-1.5 bg-transparent py-1 aria-[pressed=false]:line-through"
              onClick={() =>
                setHidden((old) =>
                  old.includes(s.name) ? old.filter((n) => n !== s.name) : [...old, s.name],
                )
              }
            >
              <svg className="h-2.5 w-6 shrink-0" viewBox="0 0 24 10" aria-hidden="true">
                <line
                  x1="0"
                  y1="5"
                  x2="24"
                  y2="5"
                  stroke={s.color}
                  strokeWidth="2"
                  strokeDasharray={s.dash}
                />
              </svg>
              {s.name}
            </button>
          ))}
        <span className="ml-auto" aria-hidden="true" />
        {range && (
          <button type="button" className={LINK} onClick={() => setRange(null)}>
            {t("chart.whole")}
          </button>
        )}
        {!large && (
          <button type="button" className={LINK} onClick={() => setOpen(true)}>
            <Maximize2 className="size-3.5" aria-hidden="true" />
            {t("chart.enlarge")}
          </button>
        )}
      </div>
      {!large && (
        <Dialog open={open} onOpenChange={setOpen} title={title} full>
          <div className="p-5">
            <ExperimentChart {...props} large />
          </div>
        </Dialog>
      )}
    </div>
  );
}
