// A photo, truth or a prediction. Two views share the same judgement marks and zoom.
import { BoxedImage } from "@/components/charts";
import { t } from "@/i18n";
import type { ImageResult, PicturePair } from "@/lib/imageChanges";
import { MARK_STYLE } from "@/lib/judged";

const added = "var(--chart-1)";
const removed = "var(--chart-5)";

export function Dot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="inline-block size-2.5 shrink-0 rounded-sm"
      style={{ backgroundColor: color }}
    />
  );
}

export function resultText(result: ImageResult): string {
  return result.missed !== undefined
    ? t("expected.misread", {
        errors: result.errors,
        missed: result.missed || "—",
        extra: result.extra || "—",
      })
    : t("expected.result", {
        errors: result.errors,
        actual: result.actual || "—",
        predicted: result.predicted || "—",
      });
}

/** Same projection and masks on the proposal's miniature and the enlarged evidence. */
export function PictureFrame({
  result,
  src,
  label,
  mode,
  regions,
  height,
  zoom,
  origin,
}: {
  result: ImageResult;
  src: string;
  label: string;
  mode: "truth" | "prediction" | "photo";
  regions?: PicturePair["regions"];
  height: string;
  zoom?: boolean;
  origin?: string;
}) {
  const boxes = result.boxes?.filter((b) =>
    mode === "truth"
      ? b.kind === "true"
      : mode === "prediction" && (b.kind === "predicted" || b.mark === "missed"),
  );
  const size = result.size;
  return (
    <div
      className="max-w-full"
      style={{ width: size ? `calc(${height} * ${size[0] / size[1]})` : "100%" }}
    >
      <div style={zoom ? { transform: "scale(2)", transformOrigin: origin } : undefined}>
        {size ? (
          <BoxedImage
            comparison
            image={{ key: result.sha, src, caption: label, size, boxes: regions ? [] : boxes }}
            regions={
              regions
                ? [
                    { mask: regions.added.mask, fill: added },
                    { mask: regions.removed.mask, fill: removed },
                  ]
                : undefined
            }
          />
        ) : (
          <img src={src} alt={label} className="w-full object-contain" style={{ height }} />
        )}
      </div>
    </div>
  );
}

export function Picture({
  result,
  src,
  label,
  mode,
  regions,
  compact,
  zoom,
  origin,
  point,
}: {
  result: ImageResult;
  src: string;
  label: string;
  mode: "truth" | "prediction" | "photo";
  regions?: PicturePair["regions"];
  compact: boolean;
  zoom: boolean;
  origin: string;
  point: (origin: string) => void;
}) {
  const height = compact ? "13.5rem" : "min(49vh, 36rem)";
  return (
    <div className="flex min-w-0 flex-col items-center gap-1">
      <div className="flex flex-wrap items-center justify-center gap-x-1.5 text-small font-semibold tabular-nums">
        {label}
        {!regions && mode === "prediction" && (
          <span className="text-xs font-normal">
            {t("change.errors", { count: result.errors })}
          </span>
        )}
      </div>
      <div
        className={`flex w-full items-center justify-center overflow-hidden rounded-md bg-backdrop ${zoom ? "cursor-crosshair" : ""}`}
        style={{ height }}
        onPointerMove={(e) => {
          if (!zoom) return;
          const r = e.currentTarget.firstElementChild!.getBoundingClientRect();
          const percent = (v: number) => Math.min(100, Math.max(0, v * 100));
          point(
            `${percent((e.clientX - r.left) / r.width)}% ${percent((e.clientY - r.top) / r.height)}%`,
          );
        }}
      >
        <PictureFrame
          result={result}
          src={src}
          label={label}
          mode={mode}
          regions={regions}
          height={height}
          zoom={zoom}
          origin={origin}
        />
      </div>
      {regions ? (
        <span className="flex flex-wrap items-center justify-center gap-x-2 text-xs tabular-nums">
          <Dot color={added} />
          {t("change.plus", { n: regions.added.pixels.toLocaleString() })}
          <Dot color={removed} />
          {t("change.minus", { n: regions.removed.pixels.toLocaleString() })}
        </span>
      ) : result.boxes &&
        mode === "prediction" &&
        (!result.boxes.length || result.boxes.some((box) => box.mark)) ? (
        <span className="flex flex-wrap items-center justify-center gap-x-1.5 text-xs tabular-nums">
          {(["hit", "wrong", "missed"] as const).map((k) => (
            <span key={k} className="inline-flex items-center gap-1">
              <Dot color={MARK_STYLE[k].color} />
              {t(`change.${k}`)} {result.boxes?.filter((b) => b.mark === k).length}
            </span>
          ))}
        </span>
      ) : mode === "truth" ? (
        <span className="text-xs text-muted-foreground">{result.actual}</span>
      ) : null}
      {!regions &&
        mode === "prediction" &&
        (!result.boxes || (result.boxes.length > 0 && !result.boxes.some((box) => box.mark))) && (
          <span className="text-xs [overflow-wrap:anywhere]">{resultText(result)}</span>
        )}
    </div>
  );
}
