import { TILE_SIZES } from "@/lib/address";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { errorTone } from "@/lib/imageChanges";
import { go, type GalleryFilter } from "@/lib/route";
import {
  atReport,
  countOf,
  experimentPage,
  galleryPage,
  galleryReport,
  page,
  previousMeasuredReport,
  useGallery,
  type Desk,
} from "@/lib/workspace";
import { PictureFrame, resultText } from "./Picture";
import {
  SeedPicker,
  muted,
  panel,
  ReadMessage,
  ReportPicker,
  segment,
  TrialPickers,
} from "./WorkSelection";

export function GalleryView({ desk: d }: { desk: Desk }) {
  const { route, trial, against } = d;
  const size = route.tiles ?? "medium";
  const small = size === "small";
  const large = size === "large";
  const height = small ? "6.5rem" : large ? "18rem" : "10rem";
  const category = against ? (route.category ?? "all") : "all";
  const offset = route.offset ?? 0;
  const { data, error } = useGallery(d, {
    view: "grid",
    category,
    offset,
    ...(route.order ? { order: route.order } : {}),
  });
  if (!d.paths.length && !d.reports.length) return <p>{t("trial.none")}</p>;
  const change = (k: GalleryFilter, at = 0) => go(galleryPage(d, k, at));
  const filters: GalleryFilter[] = ["all", "fewer", "more", "equal"];
  const good = data && !data.missing;
  const report = galleryReport(d);
  const unavailable =
    report && (!trial || (data?.missing === "no_scored_run" && route.seed == null));
  const prior = unavailable && previousMeasuredReport(d);
  return (
    <div
      className="flex flex-col gap-3"
      data-open-report={!route.trial ? d.report?.number : undefined}
    >
      <section className={panel + " flex flex-wrap items-center gap-x-5 gap-y-2"}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <ReportPicker desk={d} />
          {report?.best && report.best !== trial && (
            <Button
              data-best-gallery={report.best}
              className="ml-auto"
              variant="link"
              onClick={() =>
                go(
                  page(route.experimentId, "gallery", {
                    report: report.number,
                    trial: report.best!,
                    against: 0,
                  }),
                )
              }
            >
              {t("desk.bestImages", { n: report.best })}
            </Button>
          )}
        </div>
        {!!d.paths.length && (
          <TrialPickers desk={d}>{good && <SeedPicker desk={d} data={data} />}</TrialPickers>
        )}
        {good && (
          <div
            className="flex w-full flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-2"
            data-filters=""
          >
            <label className="flex items-center gap-1 text-small">
              {t("desk.sortImages")}
              <select
                value={route.order ?? "name"}
                onChange={(e) =>
                  go(
                    {
                      ...galleryPage(d, category),
                      order: e.target.value === "errors" ? "errors" : undefined,
                    },
                    "select",
                  )
                }
                className="rounded border border-line bg-sheet p-1"
              >
                <option value="name">{t("desk.nameOrder")}</option>
                <option value="errors">{t("desk.errorOrder")}</option>
              </select>
            </label>
            {against &&
              filters.map((k) => (
                <button
                  type="button"
                  className={segment}
                  key={k}
                  aria-pressed={k === category}
                  onClick={() => change(k)}
                >
                  {t(k === "all" ? "desk.showAll" : k === "equal" ? "desk.equal" : "change." + k)}{" "}
                  <b>{countOf(data, k)}</b>
                </button>
              ))}
            <small className={muted + " ml-auto"}>
              {t("desk.seedPair", { seeds: data.seeds.join(" → ") })} · {t("desk.select")}{" "}
              {t("desk.total", { count: data.count, total: data.total })}
            </small>
          </div>
        )}
        {good &&
          against &&
          ["equal", "changed", "confidence", "same"].includes(category) &&
          countOf(data, "equal") > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-small">
              <span className={muted}>{t("desk.equalDetail")}</span>
              {(["changed", "confidence", "same"] as const)
                .filter((k) => countOf(data, k) > 0)
                .map((k) => (
                  <button
                    className="cursor-pointer border-b border-transparent text-action hover:underline aria-pressed:border-action aria-pressed:font-semibold"
                    aria-pressed={category === k}
                    key={k}
                    onClick={() => change(category === k ? "equal" : k)}
                  >
                    {t(`change.${k}`)} {countOf(data, k)}
                  </button>
                ))}
            </div>
          )}
      </section>
      {unavailable && (
        <div data-gallery-context="" className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {prior && (
            <Button
              data-prior-report={prior.number}
              onClick={() => go(atReport(route.experimentId, "gallery", prior.number))}
            >
              {t("desk.previousScored", { n: prior.number })}
            </Button>
          )}
        </div>
      )}
      {!trial ? (
        <p>{t("desk.noSubject")}</p>
      ) : !good ? (
        <ReadMessage desk={d} data={data} error={error} />
      ) : (
        <>
          <div
            role="group"
            aria-label={t("gallery.size")}
            className="flex flex-wrap items-center gap-1 self-end text-body"
          >
            <span className="mr-2 text-muted-foreground">{t("gallery.size")}</span>
            {TILE_SIZES.map((tiles) => (
              <button
                key={tiles}
                type="button"
                data-tiles={tiles}
                className={
                  segment + " min-w-12 pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"
                }
                aria-pressed={tiles === size}
                onClick={() => go({ ...route, tiles }, "select")}
              >
                {t(`gallery.size.${tiles}`)}
              </button>
            ))}
          </div>
          <div
            data-gallery=""
            className={
              small
                ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,8rem),1fr))] gap-2"
                : large
                  ? "grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-3"
                  : "grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3"
            }
          >
            {data.images.map((row) => {
              const { result } = row;
              if (!result) return null;
              const label = t("desk.nErrors", {
                value: (row.before == null ? "" : row.before + " → ") + row.after,
              });
              return (
                <button
                  key={row.sha}
                  type="button"
                  data-gallery-image={row.sha}
                  title={row.name}
                  className="group flex min-w-0 cursor-pointer flex-col gap-2 rounded-lg border border-line bg-sheet p-2 text-left hover:border-action focus-visible:outline-action"
                  onClick={() => go(experimentPage(d, "output", row.sha))}
                >
                  <div
                    style={{ height }}
                    className="flex w-full items-center justify-center overflow-hidden rounded bg-backdrop"
                  >
                    <PictureFrame
                      src={`/v1/experiments/${route.experimentId}/images/${row.sha}?width=480`}
                      result={result}
                      label={row.name}
                      mode="prediction"
                      height={height}
                    />
                  </div>
                  <div className="flex w-full flex-wrap items-baseline justify-between gap-1 px-1 text-small">
                    {!small && (
                      <span className="min-w-0 truncate group-hover:text-action">{row.name}</span>
                    )}
                    <b className={row.before != null ? errorTone(row.before, row.after) : ""}>
                      {label}
                    </b>
                  </div>
                  {!small && !result.boxes && (
                    <span className={muted + (large ? " px-1" : " line-clamp-2 px-1")}>
                      {resultText(result)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {!data.images.length && <p>{t("desk.noResults")}</p>}
          {(offset > 0 || data.count > data.page_size) && (
            <div className="flex items-center justify-center gap-3">
              <Button
                disabled={!offset}
                onClick={() => change(category, Math.max(0, offset - data.page_size))}
              >
                <ChevronLeft className="size-4" />
                {t("desk.previous")}
              </Button>
              <span>
                {offset + 1} – {offset + data.images.length} / {data.count}
              </span>
              <Button
                disabled={offset + data.page_size >= data.count}
                onClick={() => change(category, offset + data.page_size)}
              >
                {t("desk.next")}
                <ChevronRight className="size-4" />
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
