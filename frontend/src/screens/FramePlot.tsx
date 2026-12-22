import { t } from "@/i18n";
import { plotFrames } from "@/lib/framePlot";
import { togglePoint, type Frame, type Track } from "@/lib/workspace";

export function frameName(f: Frame, trial: number, against?: number) {
  const point =
    f.step === 0 ? t("desk.initial") : f.step != null ? t("desk.step", { n: f.step }) : null;
  if (f.kind === "step") return point ?? "—";
  return [t("trial.number", { number: f.kind === "before" ? against! : trial }), point]
    .filter(Boolean)
    .join(" · ");
}

export function FramePlot({
  frames,
  track,
  threshold,
  trial,
  against,
  points,
  setPoints,
}: {
  frames: Frame[];
  track?: Track;
  threshold: number | null;
  trial: number;
  against?: number;
  points: number[];
  setPoints: (points: number[]) => void;
}) {
  const plot = plotFrames(frames, track);
  const label = t(
    track?.truth
      ? "desk.truthScore"
      : track
        ? "desk.score"
        : plot.probability
          ? "desk.prob"
          : "desk.errors",
  );
  return (
    <div
      data-frame-plot=""
      className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-2"
    >
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 @min-[45rem]:w-40 @min-[45rem]:flex-col">
        <b>{label}</b>
        {track && threshold != null && (
          <small className="text-small text-muted-foreground">
            {t("desk.threshold", { n: threshold })}
          </small>
        )}
        <small className="text-small text-muted-foreground">{t("desk.pointHint")}</small>
      </div>
      <div className="min-w-0 flex-1 basis-64 overflow-x-auto" data-restore="timeline">
        <div
          className="relative h-[7.45rem] [@media(max-height:850px)]:h-[6.6rem]"
          style={{ minWidth: frames.length * 5.2 + "rem" }}
        >
          <svg
            className="pointer-events-none absolute inset-x-0 top-0 h-[81%] w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {track && threshold != null && (
              <line
                x1="0"
                x2="100"
                y1={81 - 58 * threshold}
                y2={81 - 58 * threshold}
                vectorEffect="non-scaling-stroke"
                stroke="var(--muted)"
                strokeDasharray="6 4"
              />
            )}
            {plot.points.map((p, i) => {
              const other = plot.points[i - 1];
              if (!p.connects || other.y == null || p.y == null) return null;
              return (
                <line
                  key={i}
                  x1={other.x}
                  y1={other.y}
                  x2={p.x}
                  y2={p.y}
                  vectorEffect="non-scaling-stroke"
                  stroke="var(--action)"
                  strokeWidth="1.6"
                />
              );
            })}
          </svg>
          <div
            className="absolute inset-0 grid"
            style={{ gridTemplateColumns: `repeat(${frames.length},minmax(0,1fr))` }}
          >
            {plot.points.map(({ frame: f, y, value }, i) => {
              const on = points.includes(i);
              const name = frameName(f, trial, against);
              const text = value == null ? "—" : value.toFixed(track || plot.probability ? 3 : 0);
              return (
                <button
                  key={i}
                  type="button"
                  title={name + " · " + label + " " + text}
                  aria-pressed={on}
                  data-time={i}
                  onClick={() => setPoints(togglePoint(points, i))}
                  className="relative h-full cursor-pointer rounded-md text-center text-small tabular-nums hover:bg-action/5 aria-pressed:bg-action/10 aria-pressed:font-semibold aria-pressed:text-action"
                >
                  <span
                    className="pointer-events-none absolute inset-x-0 flex -translate-y-full flex-col items-center gap-0.5 pb-1.5"
                    style={{ top: (y ?? 51) * 0.81 + "%" }}
                  >
                    <span className="rounded bg-sheet/95 px-0.5 leading-none">{text}</span>
                  </span>
                  {y != null && (
                    <span
                      className={
                        "pointer-events-none absolute left-1/2 size-2.5 -translate-1/2 rounded-full border-2 border-action " +
                        (on ? "bg-action ring-2 ring-sheet" : "bg-sheet")
                      }
                      style={{ top: y * 0.81 + "%" }}
                    />
                  )}
                  <span className="pointer-events-none absolute inset-x-0 bottom-1 truncate px-0.5 leading-snug">
                    {f.step != null ? t("desk.step", { n: f.step }) : name}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
