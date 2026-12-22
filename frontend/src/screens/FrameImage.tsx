import { useId } from "react";
import type { ImageResult } from "@/lib/imageChanges";
import { cropBox, frameMarks } from "@/lib/framePlot";
import { MARK_STYLE } from "@/lib/judged";
import type { Track } from "@/lib/workspace";

/** Keep the same image coordinates for the photo, the mask PNG, boxes and crop. */
export function FrameImage({
  src,
  result,
  track,
  zoom,
  photo,
  label,
}: {
  src: string;
  result: ImageResult;
  track?: Track;
  zoom: boolean;
  photo?: boolean;
  label: string;
}) {
  const prefix = useId().replace(/[^a-z0-9_-]/gi, "");
  if (!result.size) return <img src={src} alt={label} className="size-full object-contain" />;
  const [w, h] = result.size;
  const region = cropBox(result.size, zoom ? track : undefined);
  const marks = frameMarks(result, !!photo, zoom, track);
  const highlights = track ? [track.box] : [];
  if (track && photo && zoom)
    highlights.push([region[0], region[1], region[0] + region[2], region[1] + region[3]]);
  return (
    <svg
      className="size-full"
      viewBox={(photo ? [0, 0, w, h] : region).join(" ")}
      role="img"
      aria-label={label}
    >
      <image href={src} width={w} height={h} />
      {marks.map((b, i) => {
        const [x, y, x1, y1] = b.box;
        const fill = photo ? "var(--chart-1)" : MARK_STYLE[b.mark ?? "wrong"].color;
        if (b.mask && !photo && b.mark !== "missed") {
          const [l, top, r, bottom] = b.mask.box,
            key = prefix + "-" + i;
          return (
            <g key={i} data-mark={b.candidate}>
              <mask
                id={key}
                maskUnits="userSpaceOnUse"
                x={l}
                y={top}
                width={r - l}
                height={bottom - top}
              >
                <image href={b.mask.src} x={l} y={top} width={r - l} height={bottom - top} />
              </mask>
              <rect
                x={l}
                y={top}
                width={r - l}
                height={bottom - top}
                fill={fill}
                fillOpacity=".53"
                mask={"url(#" + key + ")"}
              />
            </g>
          );
        }
        return (
          <rect
            key={i}
            x={x}
            y={y}
            width={x1 - x}
            height={y1 - y}
            stroke={fill}
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
            strokeDasharray={b.mark === "missed" ? "4 3" : undefined}
            fill={fill}
            fillOpacity=".08"
          />
        );
      })}
      {highlights.map(([l, top, r, bottom], i) => (
        <g key={i}>
          <rect
            x={l}
            y={top}
            width={r - l}
            height={bottom - top}
            stroke="white"
            strokeOpacity=".8"
            fill="none"
            strokeWidth="3.4"
            vectorEffect="non-scaling-stroke"
          />
          <rect
            x={l}
            y={top}
            width={r - l}
            height={bottom - top}
            stroke="var(--action)"
            strokeDasharray={photo ? "" : "6 3"}
            fill="none"
            strokeWidth="2"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      ))}
    </svg>
  );
}
