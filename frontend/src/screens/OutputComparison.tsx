import { useScreenFocus } from "@/lib/screenFocus";
import { depthOf } from "@/lib/address";
import { photoReading } from "@/lib/experimentReading";
import { useEffect } from "react";
import { ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { candidateIndex, frameCounts, frameSeries } from "@/lib/framePlot";
import { go, goBack, type Workspace } from "@/lib/route";
import {
  atReport,
  defaultImage,
  defaultTrack,
  sampleList,
  selectedPoints,
  useGallery,
  type Desk,
  type Gallery,
  type GalleryRow,
  type Frame,
  type Track,
} from "@/lib/workspace";
import { FrameImage } from "./FrameImage";
import { FramePlot, frameName } from "./FramePlot";
import { Dot, resultText } from "./Picture";
import { SeedPicker, field, muted, panel, ReadMessage, segment } from "./WorkSelection";

function ImagePicker({ desk: d, rows, row }: { desk: Desk; rows: GalleryRow[]; row: GalleryRow }) {
  const { route } = d;
  const { data, error } = useGallery(d, route.group ? { view: "evidence" } : null);
  const samples = route.group && data?.groups ? data.groups[route.group] : undefined;
  const options = sampleList(rows, samples);
  const at = options.findIndex(
    (o) => o.sha === row.sha && (!samples || o.candidate === route.candidate),
  );
  if (route.group && !data && !error) return <span className={muted}>{t("desk.loading")}</span>;
  if (route.group && (!samples || at < 0))
    return (
      <span role="alert" className="text-failed">
        {error ? errorText(error) : t("desk.noIdentity")}
      </span>
    );
  if (options.length === 1) return <span className="truncate text-body">{row.name}</span>;
  const choose = (i: number) => {
    const next = options[i];
    go({
      ...route,
      image: next.sha,
      track: undefined,
      candidate: next.candidate,
      crop: samples ? route.crop : undefined,
    });
  };
  const arrow = (step: number) => {
    const Icon = step < 0 ? ChevronLeft : ChevronRight;
    const other = options[at + step];
    return (
      <Button
        size="small"
        disabled={!other}
        aria-label={t(step < 0 ? "desk.previous" : "desk.next")}
        onClick={() => choose(at + step)}
      >
        <Icon className="size-4" aria-hidden />
      </Button>
    );
  };
  return (
    <div className="flex min-w-0 max-w-full items-center gap-1.5">
      {arrow(-1)}
      <select
        className={field + " max-w-60 flex-1"}
        aria-label={t("desk.pickImage")}
        value={at}
        onChange={(e) => choose(Number(e.target.value))}
      >
        {options.map((v, i) => (
          <option key={v.sha + (v.candidate ?? "")} value={i}>
            {v.name} · {i + 1} / {options.length} {!samples && t("desk.byName")}
          </option>
        ))}
      </select>
      {arrow(1)}
    </div>
  );
}

function resultLabel(
  f: Frame,
  score: number | null | undefined,
  threshold: number | null,
  track?: Track,
) {
  if (score === null) return t("desk.scoreMissing");
  if (score !== undefined) {
    const mark =
      track && !track.truth
        ? f.result.boxes?.find((b) => b.candidate === track.candidate)?.mark
        : undefined;
    const label =
      mark === "wrong"
        ? t("path.extra")
        : mark === "hit"
          ? t("desk.hit")
          : threshold != null && (score < threshold || score === 0)
            ? t("desk.excluded")
            : "";
    return [label, score.toFixed(3)].filter(Boolean).join(" ");
  }
  return t("desk.errorCount", { n: f.result.errors });
}

function selection({ tracks, threshold, frames }: Gallery, route: Workspace) {
  const initial = route.candidate
    ? candidateIndex(tracks, route.candidate)
    : defaultTrack(tracks, threshold, frames.at(-1)?.result);
  const which = route.track ?? initial;
  const track = tracks[which - 1];
  return { initial, which, track, crop: !!track && (route.crop ?? true) };
}

function Board({
  desk: d,
  index,
  row,
  data,
  full,
  enlarge,
}: {
  desk: Desk;
  index: Gallery;
  row: GalleryRow;
  data: Gallery;
  full: boolean;
  enlarge: () => void;
}) {
  const { route } = d;
  const { frames, tracks, trial, against, threshold } = data;
  const pair = !!route.compare && !!against;
  const depth = full ? "detail" : depthOf(route);
  const detail = depth === "detail";
  const brief = depth === "brief";
  const { timeline, points, errors } = frameSeries(frames, pair, route.points);
  const original = !timeline || points.join() === selectedPoints(frames.length).join();
  const { initial, which, track, crop } = selection(data, route);
  const visible = points.map((i) => frames[i]);
  const counts = !brief && !crop ? frameCounts(visible) : undefined;
  const separator = pair ? " / " : " → ";
  // The base is a separate run. All checkpoints come from the trial.
  const seeds = data.seeds.filter((_, i) =>
    visible.some((f) => (f.kind === "before" ? 0 : data.seeds.length - 1) === i),
  );
  const change = (edit: Partial<Workspace>) => go({ ...route, ...edit });
  const source = `/v1/experiments/${route.experimentId}/images/${row.sha}`;
  const showInput = !brief || points.length < 2;
  const columns = points.length + Number(showInput);
  const expected = !pair && original && index.expected[row.sha];
  const finding = !pair && photoReading(d, row.sha, { points, original });
  const photo = (i: number) => {
    const input = i < 0;
    const f = frames[input ? 0 : i];
    const score = track ? track.scores[i] : f.result.true_score;
    const label = input
      ? t("desk.input")
      : f.kind === "step"
        ? [t("trial.number", { number: trial }), frameName(f, trial)].join(" · ")
        : frameName(pair ? { ...f, step: null } : f, trial, against ?? undefined);
    const detail = input ? f.result.actual : resultLabel(f, score, threshold, track);
    return (
      <button
        key={i}
        data-frame={i}
        type="button"
        onClick={enlarge}
        className={
          "@container flex min-w-0 flex-col gap-1.5 text-left " +
          (full ? "cursor-zoom-out" : "cursor-zoom-in")
        }
      >
        <span className="flex h-11 w-full flex-col items-start justify-end text-small tabular-nums @min-[16rem]:h-6 @min-[16rem]:flex-row @min-[16rem]:items-center @min-[16rem]:justify-between @min-[16rem]:gap-1">
          <b className="min-w-0 max-w-full truncate" title={label}>
            {label}
          </b>
          <span
            className="min-w-0 max-w-full truncate text-right text-muted-foreground"
            title={detail}
          >
            {detail}
          </span>
        </span>
        <span
          className={
            "relative block w-full shrink-0 overflow-hidden rounded-md bg-backdrop " +
            (full
              ? timeline
                ? "h-[max(16rem,calc(100dvh-25rem))]"
                : "h-[max(16rem,calc(100dvh-16rem))]"
              : timeline
                ? "h-[clamp(11rem,calc(100dvh-43.5rem),min(30vh,25rem))]"
                : "h-[clamp(14rem,calc(100dvh-34rem),min(44vh,32rem))]")
          }
        >
          <FrameImage
            src={source}
            result={f.result}
            track={track}
            zoom={crop}
            photo={input}
            label={label}
          />
        </span>
        {!f.result.boxes && (
          <span className={muted + " line-clamp-2 h-10"}>{!input && resultText(f.result)}</span>
        )}
      </button>
    );
  };
  return (
    <div
      className={
        "@container flex min-w-0 flex-col gap-2.5 [@media(max-height:850px)]:gap-1.5 " +
        (full ? "p-2" : "")
      }
      data-compare={full ? "large" : "inline"}
    >
      <div className="flex flex-wrap items-center gap-2" data-photo-controls="">
        <ImagePicker desk={d} row={row} rows={index.images} />
        <SeedPicker desk={d} data={data} />
        {!!tracks.length && (
          <select
            className={field + " max-w-60"}
            aria-label={t("desk.subjectPoint")}
            value={track ? which : 0}
            onChange={(e) =>
              change({ track: Number(e.target.value), candidate: undefined, group: undefined })
            }
          >
            <option value={0}>{t("desk.errors")}</option>
            {tracks.map((v, i) => (
              <option key={v.candidate} value={i + 1}>
                {t(v.truth ? "desk.truthObject" : "desk.candidate", { n: v.truth ?? i + 1 })}{" "}
                {v.scores[0]?.toFixed(3) ?? "—"} {pair ? " / " : " → "}{" "}
                {v.scores.at(-1)?.toFixed(3) ?? "—"}
              </option>
            ))}
          </select>
        )}
        {track && (
          <div className="ml-auto flex gap-1">
            {[false, true].map((z) => (
              <button
                type="button"
                key={String(z)}
                className={segment}
                aria-pressed={crop === z}
                onClick={() => change({ crop: z })}
              >
                {t(z ? "desk.zoom" : "desk.full")}
              </button>
            ))}
          </div>
        )}
        {!full && (
          <Button size="small" onClick={enlarge} data-enlarge="" aria-label={t("desk.expand")}>
            <Maximize2 className="size-4" aria-hidden />
            {t("desk.expand")}
          </Button>
        )}
      </div>
      {(route.candidate && !initial) || (which && !track) ? (
        <p className={"m-0 " + muted}>{t("desk.noIdentity")}</p>
      ) : null}
      {!full && !pair && timeline && (
        <button
          type="button"
          data-edit-points=""
          className="flex min-h-11 cursor-pointer items-center justify-between pointer-coarse:min-h-[44px] gap-2 text-small text-action"
          aria-expanded={detail}
          onClick={() => go({ ...route, depth: detail ? "explain" : "detail" }, "select")}
        >
          <span className="text-muted-foreground">{t("depth.frames", { n: points.length })}</span>
          {t(detail ? "flow.hidePoints" : "depth.pickFrames")}
        </button>
      )}
      {/* The plot stays above the row so scrollbars and wrapped captions cannot move its targets. */}
      {detail && timeline && (
        <FramePlot
          trial={trial}
          against={against ?? undefined}
          frames={frames}
          track={track}
          threshold={threshold}
          points={points}
          setPoints={(values) => change({ points: values })}
        />
      )}
      <div
        className="min-w-0 overflow-x-auto [scrollbar-width:thin]"
        data-frame-row=""
        data-restore={full ? undefined : "frames"}
      >
        <div
          className="grid items-start gap-3"
          style={{
            gridTemplateColumns: `repeat(${Math.max(columns, 2)},minmax(0,1fr))`,
            minWidth: columns > 2 ? `min(${columns * 11}rem, ${columns * 46}cqw)` : undefined,
          }}
        >
          {showInput && photo(-1)}
          {points.map(photo)}
          {detail && !points.length && (
            <div className="m-auto text-muted-foreground">{t("desk.choosePoints")}</div>
          )}
        </div>
      </div>
      <div className={"flex min-h-5 flex-wrap items-center gap-x-3 gap-y-1 " + muted}>
        {frames[0].result.boxes && (
          <>
            {track && (
              <span className="flex items-center gap-1">
                <Dot color="var(--action)" />
                {t(track.truth ? "desk.truthFrame" : "desk.trackFrame")}
              </span>
            )}
            {crop && track && !track.truth ? (
              <span>{t("desk.onlyCandidate")}</span>
            ) : (
              <>
                <span className="flex items-center gap-1">
                  <Dot color="var(--chart-3)" />
                  {t("desk.hit")}
                  {counts && <b data-frame-count="hit">{counts.hit.join(separator)}</b>}
                </span>
                <span className="flex items-center gap-1">
                  <Dot color="var(--chart-2)" />
                  {t("path.extra")}
                  {counts && <b data-frame-count="wrong">{counts.wrong.join(separator)}</b>}
                </span>
                <span className="flex items-center gap-1">
                  <Dot color="var(--chart-4)" />
                  {t("path.missed")}
                  {counts && <b data-frame-count="missed">{counts.missed.join(separator)}</b>}
                </span>
              </>
            )}
          </>
        )}
        {track && errors.length > 0 && (
          <b className="ml-auto min-w-0 truncate text-ink" data-photo-errors="">
            {t("desk.allErrors", { value: errors.join(separator) })}
          </b>
        )}
      </div>
      {!brief && (
        <div className={"flex flex-wrap justify-between gap-2 " + muted}>
          <span className="min-w-0 flex-1 basis-72 [overflow-wrap:anywhere]">
            {expected ? (
              <>
                <b>{t("desk.expectation")}</b> {expected}
              </>
            ) : null}
            {!pair && !!d.path?.measured?.steps && !timeline ? t("desk.noPoints") : null}
          </span>
          {seeds.length > 0 && (
            <span>
              {seeds.length === 2
                ? t("desk.leftRightSeeds", { left: seeds[0], right: seeds[1] })
                : t("desk.seedPair", { seeds: seeds.join(separator) })}
            </span>
          )}
        </div>
      )}
      {finding && !full && (
        <div
          data-photo-finding=""
          className={
            "flex flex-wrap items-baseline gap-x-3 rounded-md bg-surface px-3 py-2 text-body leading-relaxed [overflow-wrap:anywhere] " +
            (brief ? "order-first" : "")
          }
        >
          <Button
            variant="link"
            size="small"
            onClick={() => go(atReport(route.experimentId, "report", finding.number), "visit")}
          >
            {t("synthesis.source", { n: finding.number })} ↗
          </Button>
          <span className="min-w-0 flex-1 basis-80">{finding.text}</span>
        </div>
      )}
    </div>
  );
}

function useOutput(d: Desk) {
  const { route } = d;
  const list = useGallery(
    d,
    route.category && route.category !== "all" ? { category: route.category } : {},
  );
  const index = list.data;
  const rows = index?.images;
  const expected =
    rows &&
    Object.keys(index!.expected)
      .map((sha) => rows.find((r) => r.sha === sha))
      .find(Boolean);
  const row = route.image
    ? rows?.find((r) => r.sha === route.image)
    : (expected ?? (rows && defaultImage(rows)));
  const detail = useGallery(d, route.image || row ? { image: route.image ?? row!.sha } : null);
  const sha = row?.sha;
  useEffect(() => {
    if (!route.image && sha)
      go({ ...route, trial: d.trial, against: d.against ?? 0, image: sha }, "resolve");
  }, [route, sha, d.trial, d.against]);
  return { list, index, row, rows, detail };
}

/** The final image produced by the trial, never a hidden layer activation. */
export function ModelExample({ desk: d }: { desk: Desk }) {
  const { route } = d;
  const { list, index, row, detail } = useOutput(d);
  const data = detail.data;
  if (!index || index.missing) return <ReadMessage desk={d} data={index} error={list.error} />;
  if (!row) return <span className={muted}>{t("desk.sampleError")}</span>;
  if (!data || data.missing) return <ReadMessage desk={d} data={data} error={detail.error} />;
  const { track, crop } = selection(data, route);
  const { trial, against, frames, threshold } = data;
  const src = `/v1/experiments/${route.experimentId}/images/${row.sha}`;
  const classified = frames.every((f) => f.result.true_score != null && f.result.predicted != null);

  return (
    <button
      type="button"
      data-model-example={row.sha}
      title={t("net.showSample")}
      className="group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-md text-left text-small focus-visible:outline-action"
      onClick={() => go({ ...route, area: "output", image: row.sha })}
    >
      <span className="flex w-full items-center gap-2">
        <b className="shrink-0">{t("net.sample")}</b>
        <span className="truncate text-action group-hover:underline">{row.name}</span>
        <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-action" />
      </span>
      {classified ? (
        <span
          data-class-prediction=""
          className="grid w-full grid-cols-[minmax(5rem,33%)_1fr] items-center gap-3"
        >
          <img
            className="aspect-square w-full rounded-md bg-backdrop object-contain"
            src={src}
            alt={row.name}
          />
          <span className="flex min-w-0 flex-col gap-2 tabular-nums">
            <span className="flex flex-wrap items-center justify-between gap-1">
              <b>{t("net.exampleCorrect", { name: frames[0].result.actual ?? "—" })}</b>
              <span className={muted}>{t("desk.prob")}</span>
            </span>
            {frames.map((f) =>
              f.kind === "step" ? null : (
                <span key={f.kind} className="flex min-w-0 flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-x-3">
                    <b>{t("trial.number", { number: f.kind === "before" ? against! : trial })}</b>
                    <span className={f.result.errors ? "text-failed" : "text-annotated-ink"}>
                      {t("net.examplePredicted", { name: f.result.predicted! })}
                    </span>
                    <b className="ml-auto">{f.result.true_score!.toFixed(3)}</b>
                  </span>
                  <span className="block h-2 rounded bg-track">
                    <span
                      className="block h-full rounded bg-action"
                      style={{ width: f.result.true_score! * 100 + "%" }}
                    />
                  </span>
                </span>
              ),
            )}
          </span>
        </span>
      ) : (
        <span className="grid w-full grid-cols-2 gap-2">
          {[against ? 0 : -1, frames.length - 1].map((i) => {
            const photo = i < 0;
            const frame = frames[Math.max(i, 0)];
            const label = photo
              ? t("desk.input")
              : t("trial.number", { number: i === 0 && against ? against : trial });
            const score = track ? track.scores[i] : frame.result.true_score;
            return (
              <span key={i} className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-1 tabular-nums">
                  <b>{label}</b>
                  <span>
                    {photo ? frame.result.actual : resultLabel(frame, score, threshold, track)}
                  </span>
                </span>
                <span className="relative block h-[clamp(9rem,18vh,15rem)] w-full overflow-hidden rounded-md bg-backdrop">
                  <FrameImage
                    src={src}
                    result={frame.result}
                    track={track}
                    zoom={crop}
                    photo={photo}
                    label={label}
                  />
                </span>
                {!photo && !frame.result.boxes && (
                  <span className="line-clamp-2">{resultText(frame.result)}</span>
                )}
              </span>
            );
          })}
        </span>
      )}
      {threshold != null && <span className={muted}>{t("net.limit", { n: threshold })}</span>}
    </button>
  );
}

export function OutputComparison({ desk: d }: { desk: Desk }) {
  const { route } = d;
  const full = !!route.zoom;
  const { list, index, rows, row, detail } = useOutput(d);
  useScreenFocus(row ? { kind: "image", title: row.name, reference: row.sha } : undefined);
  if (!index || index.missing) return <ReadMessage desk={d} data={index} error={list.error} />;
  if (!row)
    return (
      <div className={panel}>
        {t("desk.sampleError")}
        {!!rows?.length && (
          <Button
            onClick={() =>
              go({
                ...route,
                image: rows[0].sha,
                points: undefined,
                track: undefined,
                group: undefined,
                candidate: undefined,
                crop: undefined,
              })
            }
          >
            {t("desk.first")}
          </Button>
        )}
      </div>
    );
  const data = detail.data;
  const view = (large: boolean) =>
    !data || data.missing ? (
      <div className="flex min-h-52 flex-col gap-2">
        <ImagePicker desk={d} rows={index.images} row={row} />
        <ReadMessage desk={d} data={data} error={detail.error} />
        {!detail.error && !data && (
          <img
            className="h-[30vh] w-full rounded-md bg-backdrop object-contain"
            src={`/v1/experiments/${route.experimentId}/images/${row.sha}`}
            alt={row.name}
          />
        )}
      </div>
    ) : (
      <Board
        desk={d}
        index={index}
        data={data}
        row={row}
        full={large}
        enlarge={() => (large ? goBack() : go({ ...route, zoom: true }))}
      />
    );
  return (
    <section className={panel + " @container [@media(max-height:850px)]:py-1.5"}>
      {view(false)}
      <Dialog
        open={full}
        onOpenChange={(open) => {
          if (!open) goBack();
        }}
        title={t("desk.compareTitle") + " · " + row.name}
        full
      >
        {view(true)}
      </Dialog>
    </section>
  );
}
