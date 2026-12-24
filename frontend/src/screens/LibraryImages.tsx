import { useZoomHistory } from "@/lib/zoomHistory";
import { useState } from "react";
import type { TrainingSample } from "@/api/types";
import { BoxedImage, type GridBox } from "@/components/charts";
import { ValuesTable } from "./PlanSamples";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { useApi } from "@/lib/useApi";

type Example = TrainingSample & { boxes?: GridBox[] };
type Pictures = { samples: Example[] };

function MarkedImage({ image }: { image: Example }) {
  if (!image.size) return null;
  const [w, h] = image.size;
  return (
    <div className="grid size-full place-items-center [container-type:size]">
      <div style={{ width: `min(100%, calc(100cqh * ${w / h}))` }}>
        <BoxedImage image={{ ...image, key: image.sha, caption: image.label }} />
      </div>
    </div>
  );
}

/** The first images are identical for every experiment on the same dataset.
 * These are examples of training inputs, never predictions or test images. */
export function LibraryImages({
  id,
  count = 3,
  annotated = false,
  labelId,
}: {
  id: string;
  count?: number;
  annotated?: boolean;
  labelId?: string;
}) {
  const path = "/v1/library/snapshots/" + encodeURIComponent(id) + "/samples";
  const filter = labelId === undefined ? "" : "label_id=" + encodeURIComponent(labelId);
  const small = useApi<Pictures>(filter ? path + "?" + filter : path, "saved");
  const [original, showOriginal] = useState(false);
  const [at, select] = useZoomHistory<number | null>(null);
  const large = useApi<Pictures>(
    at !== null ? path + "?large=true" + (filter ? "&" + filter : "") : null,
    "saved",
  );
  const images = small.previous ? [] : (small.data?.samples ?? []);
  const current = at == null ? null : images[at];
  const full =
    current && !large.previous ? large.data?.samples.find((s) => s.sha === current.sha) : null;
  if (!images.length)
    return (
      <div
        className={
          "grid place-items-center rounded-md bg-sheet p-2 text-small " +
          (count === 1 ? "h-16" : "h-28")
        }
      >
        {small.error ? (
          <button type="button" onClick={small.reload} className="cursor-pointer text-failed">
            {t("library.samples.fail")} <u>{t("library.retry")}</u>
          </button>
        ) : !small.data || small.previous ? (
          t("judged.loading")
        ) : (
          t("library.samples.empty")
        )}
      </div>
    );
  return (
    <>
      <div
        data-training-images={id}
        aria-label={t("library.data.title")}
        role="group"
        className="grid gap-1 overflow-hidden rounded-md"
        style={{
          gridTemplateColumns: "repeat(" + Math.min(3, count, images.length) + ", minmax(0, 1fr))",
        }}
      >
        {images.slice(0, count).map((image, i) => (
          <button
            type="button"
            key={image.sha}
            className="relative min-w-0 cursor-zoom-in bg-sheet hover:opacity-85 focus-visible:outline-offset-[-3px]"
            onClick={() => {
              showOriginal(false);
              select(i);
            }}
            aria-label={t("library.samples", { number: i + 1 }) + " " + image.label}
          >
            <div className={count === 1 ? "h-16" : count === 3 ? "h-28" : "h-32"}>
              {annotated && image.size && image.boxes ? (
                <MarkedImage image={image} />
              ) : (
                <img src={image.src} alt={image.label} className="block size-full object-contain" />
              )}
            </div>
            {annotated && (
              <span className="block truncate px-1 py-1 text-small" title={image.label}>
                {image.label || t("dataset.noObjects")}
              </span>
            )}
          </button>
        ))}
      </div>
      {current && at !== null && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) select(null);
          }}
          title={t("library.samples.detail", { number: at + 1, total: images.length })}
        >
          <div className="flex flex-col gap-3">
            <div className="h-[min(45dvh,30rem)] w-full">
              {!original && current.boxes && current.size ? (
                <MarkedImage image={full ?? current} />
              ) : (
                <img
                  src={full?.src ?? current.src}
                  alt={current.label}
                  className="size-full object-contain"
                />
              )}
            </div>
            {current.boxes && current.boxes.length > 0 && (
              <button
                type="button"
                className="min-h-11 cursor-pointer self-center rounded-md border border-line px-4 text-action"
                onClick={() => showOriginal(!original)}
              >
                {t(original ? "dataset.showLabels" : "dataset.showOriginal")}
              </button>
            )}
            {large.error && <p className="m-0 text-failed">{t("library.samples.fail")}</p>}
            <div className="text-body [overflow-wrap:anywhere]">
              <span className="mr-2 text-muted-foreground">{t("library.samples.label")}</span>
              {current.label || t("dataset.noObjects")}
            </div>
            {current.values && <ValuesTable values={current.values} />}
            <div className="flex flex-wrap justify-center gap-1.5">
              {images.map((image, i) => (
                <button
                  type="button"
                  key={image.sha}
                  onClick={() => select(i)}
                  aria-pressed={i === at}
                  aria-label={t("library.samples", { number: i + 1 })}
                  className="size-14 cursor-pointer rounded-md border-2 border-transparent bg-surface p-0.5 aria-pressed:border-action hover:border-action"
                >
                  <img src={image.src} alt={image.label} className="size-full object-contain" />
                </button>
              ))}
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
