import { useScreenFocus } from "@/lib/screenFocus";
// Start with the distribution over all validation images. Only the selected
// image needs pixels, masks and the two sets of annotations.
import { useEffect, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Expand, ZoomIn } from "lucide-react";
import type { ObjectSet, TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import {
  type Changes,
  type Filter,
  type ImageResult,
  categories,
  colors,
  errorTone,
  changeKey,
  selectedExample,
  selectionRoute,
} from "@/lib/imageChanges";
import { go, showPath } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { Picture, Dot } from "./Picture";

const note = "text-xs text-muted-foreground";
export function Distribution({
  data,
  choose,
  compact = false,
}: {
  data: Changes;
  choose?: (filter: Filter) => void;
  compact?: boolean;
}) {
  const filters: Filter[] = compact ? [...categories] : ["all", ...categories];
  if (data.counts.expected) filters.push("expected");
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-distribution="">
      <div aria-hidden className="flex h-2 overflow-hidden rounded">
        {categories.map((k) => (
          <span
            key={k}
            style={{ width: `${(data.counts[k] / data.total) * 100}%`, backgroundColor: colors[k] }}
          />
        ))}
      </div>
      <div
        className={
          compact ? "grid grid-cols-2 gap-1 @min-[42rem]:grid-cols-1" : "flex flex-wrap gap-1"
        }
      >
        {filters.map((k) => {
          const n = k === "all" ? data.total : data.counts[k];
          const selected = !compact && data.category === k;
          const label = (
            <>
              {k !== "all" && k !== "expected" && <Dot color={colors[k]} />}
              <span>{t(`change.${k}`)}</span>
              <b className="ml-auto">{n}</b>
            </>
          );
          if (!choose)
            return (
              <span
                className={`flex gap-1.5 rounded border px-2 py-1 text-small tabular-nums items-center ${selected ? "border-action" : "border-transparent"}`}
                key={k}
              >
                {label}
              </span>
            );
          return (
            <button
              key={k}
              type="button"
              disabled={!n}
              aria-pressed={compact ? undefined : selected}
              data-filter={k}
              className={`flex min-w-0 items-center gap-1.5 rounded border px-2 py-1 text-small tabular-nums enabled:cursor-pointer disabled:text-muted-foreground ${selected ? "border-action bg-selected text-action" : "border-transparent bg-surface enabled:hover:border-action"}`}
              onClick={() => choose(k)}
            >
              {label}
            </button>
          );
        })}
      </div>
      {data.outside_more !== null && data.outside_more > 0 && (
        <span className="text-small font-semibold text-failed">
          {t("change.outside", { count: data.outside_more })}
        </span>
      )}
    </div>
  );
}

function Pictures({
  experimentId,
  data,
  compact = false,
  zoom = false,
  mode = "prediction",
}: {
  experimentId: string;
  data: Changes;
  compact?: boolean;
  zoom?: boolean;
  mode?: "truth" | "prediction" | "photo";
}) {
  const [origin, point] = useState("50% 50%");
  const pair = data.detail;
  if (!pair) return null;
  const { before, after, regions } = pair;
  const src = `/v1/experiments/${experimentId}/images/${before.sha}${compact ? "?width=520" : ""}`;
  const props = { src, compact, mode, zoom, origin, point };
  if (mode !== "prediction")
    return (
      <div data-images="">
        <Picture {...props} result={after} label={t(`change.${mode}`)} />
      </div>
    );
  const confidence = pair.confidence;
  const showDiff = regions || confidence;
  const trialLabel = (index: 0 | 1) =>
    [
      t("trial.number", { number: index ? data.trial : data.against }),
      data.seeds ? t("learn.seed", { seed: data.seeds[index] }) : "",
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <div
      className={`grid min-w-0 gap-2 ${compact ? "grid-cols-2" : "grid-cols-1 @min-[26rem]:grid-cols-2"} ${showDiff ? "@min-[37rem]:grid-cols-3" : ""}`}
      data-images=""
    >
      <Picture {...props} result={before} label={trialLabel(0)} />
      <Picture {...props} result={after} label={trialLabel(1)} />
      {confidence ? (
        <div className="col-span-full flex flex-col gap-1 rounded border border-line bg-surface px-2 py-1 @min-[37rem]:col-span-1">
          <b className="text-center text-small">{t("change.scores")}</b>
          <div
            className={`flex flex-col gap-1.5 overflow-y-auto ${compact ? "max-h-44" : "max-h-[49vh]"}`}
          >
            {confidence.map(([a, b], i) => (
              <div
                key={i}
                className="grid grid-cols-[auto_1fr_auto] items-center gap-2 text-xs tabular-nums"
                title={`${a} → ${b}`}
              >
                <span>{a.toFixed(4)}</span>
                <span className="flex flex-col gap-0.5">
                  <span className="h-1.5 rounded bg-track">
                    <span
                      className="block h-full rounded bg-muted-foreground"
                      style={{ width: `${a * 100}%` }}
                    />
                  </span>
                  <span className="h-1.5 rounded bg-track">
                    <span
                      className="block h-full rounded bg-action"
                      style={{ width: `${b * 100}%` }}
                    />
                  </span>
                </span>
                <b>{b.toFixed(4)}</b>
              </div>
            ))}
          </div>
        </div>
      ) : (
        regions && (
          <div className="col-span-full @min-[37rem]:col-span-1">
            <Picture {...props} result={after} label={t("change.area")} regions={regions} />
          </div>
        )
      )}
    </div>
  );
}

function CompareHeading({ data, children }: { data: Changes; children?: ReactNode }) {
  const [a, b] = data.objects ?? [];
  const total = (name: string, before: number, after: number) => (
    <span className="inline-flex items-baseline gap-1 text-small">
      <span className={note}>{name}</span>
      <span>{before} →</span>
      <b className={errorTone(before, after)}>{after}</b>
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
      <b>{t("change.total", { count: data.total })}</b>
      {data.seeds && data.seeds[0] !== data.seeds[1] && (
        <span className="font-semibold text-muted-foreground" data-representatives="">
          {t("change.winners", { a: data.seeds[0], b: data.seeds[1] })}
        </span>
      )}
      {data.threshold != null && (
        <span className={note}>{t("change.threshold", { score: data.threshold })}</span>
      )}
      {a && b ? (
        <>
          {total(t("path.missed"), a.missed, b.missed)}
          {total(t("path.extra"), a.extra, b.extra)}
        </>
      ) : (
        data.errors && total(t("change.errorsLabel"), data.errors[0], data.errors[1])
      )}
      {children}
    </div>
  );
}

/** The trial and its example are one reading. Its sha accompanies the person's
 * words only when both sides of this exact example are available. */
export function useChangePreview(experimentId: string, selected?: TrialPath) {
  const base = selected?.card.base;
  const seed = selected?.paired_effects?.seed;
  const path =
    selected?.measured && selected.task !== "features" && base && selected.card.base_scored
      ? `/v1/experiments/${experimentId}/objects/trial_changes?trial=${selected.trial}&against=${base}${seed == null ? "" : "&seed=" + seed}`
      : null;
  const summary = useApi<ObjectSet<Changes>>(path);
  const data = summary.previous ? null : summary.data?.items[0];
  const first = data?.examples?.[0];
  const image = useApi<ObjectSet<Changes>>(first ? `${path}&image=${first.sha}` : null);
  const full = image.previous ? null : image.data?.items[0];
  return { enabled: !!path, data, full, summaryError: summary.error, imageError: image.error };
}

export type Preview = ReturnType<typeof useChangePreview>;

export function ChangePreview({
  experimentId,
  path,
  preview,
}: {
  experimentId: string;
  path: TrialPath;
  preview?: Preview;
}) {
  // A set of several trial paths has no single conversation subject.
  const own = useChangePreview(experimentId, preview ? undefined : path);
  const { enabled, data, full, summaryError, imageError } = preview ?? own;
  if (!enabled) return null;
  const first = data?.examples?.[0];
  if (summaryError) return <span className="text-failed">{errorText(summaryError)}</span>;
  if (!data)
    return (
      <span className={note} aria-busy="true">
        {t("change.loading")}
      </span>
    );
  if (data.missing) return <span className={note}>{t(`missing.${data.missing}`)}</span>;
  const open = (category: Filter, sha?: string) =>
    go(selectionRoute(experimentId, data, category, sha));
  return (
    <section
      className="@container flex min-w-0 flex-col gap-2 border-t border-line pt-2"
      data-preview=""
    >
      <CompareHeading data={data}>
        {full?.detail && first && (
          <span className={note} title={t("change.exampleRule")}>
            {t("change.example", { image: first.name })} · {t(`change.${first.category}`)}
          </span>
        )}
        <Button
          variant="link"
          className="ml-auto text-small"
          onClick={() => open("all", first?.sha)}
        >
          <Expand className="size-3.5" aria-hidden />
          {t("change.open")}
        </Button>
      </CompareHeading>
      <div className="grid min-w-0 grid-cols-1 gap-3 @min-[42rem]:grid-cols-[minmax(11rem,0.27fr)_1fr]">
        <Distribution data={data} choose={(k) => open(k)} compact />
        {imageError ? (
          <span className="text-failed">{errorText(imageError)}</span>
        ) : full?.detail ? (
          <button
            type="button"
            className="min-w-0 cursor-zoom-in rounded-md text-left hover:ring-1 hover:ring-action"
            aria-label={t("change.open")}
            onClick={() => open("all", first?.sha)}
          >
            <Pictures experimentId={experimentId} data={full} compact />
          </button>
        ) : (
          <span className="grid min-h-32 place-content-center text-xs text-muted-foreground">
            {full?.missing ? t(`missing.${full.missing}`) : t("change.loading")}
          </span>
        )}
      </div>
    </section>
  );
}

function Details({ result }: { result: ImageResult }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 text-small tabular-nums [overflow-wrap:anywhere]">
      {result.boxes
        ?.filter((b) => b.kind === "predicted")
        .map((b, i) => (
          <span key={i}>
            {b.label} · {b.score} · {b.box.map((x) => Number(x.toFixed(1))).join(", ")}
          </span>
        ))}
      {!result.boxes && result.confidence != null && (
        <span>
          {result.predicted} · {result.confidence}
        </span>
      )}
      {result.values?.map((v, i) => (
        <span key={i}>
          {v.field} · {v.text} · {v.score}
        </span>
      ))}
    </div>
  );
}

/** Filters and exact image stay in the same object reference as the chat.
 * During a change of image show no stale pair under the new identity. */
export function ImageChanges({ experimentId, data }: { experimentId: string; data?: Changes }) {
  const [mode, setMode] = useState<"truth" | "prediction" | "photo">("prediction");
  const [zoom, setZoom] = useState(false);
  const trials = useApi<ObjectSet<TrialPath>>(`/v1/experiments/${experimentId}/objects/trial_path`);
  const row = data && !data.missing ? selectedExample(data) : undefined;
  useScreenFocus(row ? { kind: "image", reference: row.sha, title: row.name } : undefined);
  useEffect(() => {
    if (!data || data.missing || !row || data.detail) return;
    go(selectionRoute(experimentId, data, data.category, row.sha), "select");
  }, [data, experimentId, row]);
  useEffect(() => {
    if (!data?.detail) return;
    const move = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const sha = changeKey(e.key, e.target, data);
      if (!sha) return;
      e.preventDefault();
      go(selectionRoute(experimentId, data, data.category, sha), "select");
    };
    window.addEventListener("keydown", move);
    return () => window.removeEventListener("keydown", move);
  }, [data, experimentId]);
  if (!data)
    return (
      <p aria-busy="true" className="min-h-[65vh] text-small text-muted-foreground">
        {t("change.loading")}
      </p>
    );
  const open = (k: Filter, sha?: string) =>
    go(selectionRoute(experimentId, data, k, sha), "select");
  const jump = (sha?: string | null) => sha && open(data.category, sha);
  const filters = !data.missing && <Distribution data={data} choose={(k) => open(k)} />;
  return (
    <section
      className="@container flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-sheet p-3"

      data-changes=""
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1 text-small">
          {t("change.against")}
          <select
            value={data.against}
            className="min-w-0 rounded border border-line bg-surface px-2 py-1"
            onChange={(e) =>
              go(
                selectionRoute(experimentId, { ...data, against: Number(e.target.value) }, "all"),
                "select",
              )
            }
          >
            {trials.data?.items
              .filter((p) => p.trial !== data.trial)
              .map((p) => (
                <option key={p.trial} value={p.trial}>
                  {t("trial.number", { number: p.trial })}
                </option>
              ))}
          </select>
        </label>
        <ArrowRight className="size-4" aria-hidden />
        <Button
          variant="link"
          className="text-small"
          onClick={() => showPath(experimentId, data.trial)}
        >
          {t("trial.number", { number: data.trial })}
        </Button>
        {data.choices &&
          (data.choices.length > 1 || data.seed != null || data.seeds?.[0] !== data.seeds?.[1]) && (
            <div className="flex flex-wrap items-center gap-1">
              {[null, ...data.choices].map((seed) => (
                <button
                  key={seed ?? "best"}
                  type="button"
                  data-image-seed={seed ?? "best"}
                  aria-pressed={(data.seed ?? null) === seed}
                  className="cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-xs hover:border-action aria-pressed:border-action aria-pressed:bg-selected"
                  onClick={() =>
                    go(
                      selectionRoute(
                        experimentId,
                        { ...data, seed },
                        "all",
                        data.detail?.after.sha,
                      ),
                      "select",
                    )
                  }
                >
                  {seed == null ? t("learn.winners") : t("learn.seed", { seed })}
                </button>
              ))}
            </div>
          )}
        {trials.error && <span className="text-failed">{errorText(trials.error)}</span>}
      </div>
      {data.missing ? (
        <div className="flex items-center gap-2 text-small">
          <span>{t(`missing.${data.missing}`)}</span>
          {data.missing === "no_image" && (
            <Button variant="link" onClick={() => open("all")}>
              {t("change.all")}
            </Button>
          )}
        </div>
      ) : (
        <>
          {filters}
          <CompareHeading data={data}>
            <span className={note}>
              {t(data.seed == null ? "change.runs" : "change.matched", {
                base: data.runs[0],
                trial: data.runs[1],
              })}
            </span>
          </CompareHeading>
          {data.count > 0 && <span className={note}>{t("change.order")}</span>}
          {!data.count && <p className="m-0 text-muted-foreground">{t("change.empty")}</p>}
          {data.detail && row && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  size="small"
                  disabled={!data.previous}
                  aria-label={t("change.prev")}
                  onClick={() => jump(data.previous)}
                >
                  <ArrowLeft className="size-4" />
                </Button>
                <span aria-live="polite" className="text-body tabular-nums">
                  {(data.at ?? 0) + 1} / {data.count}
                </span>
                <Button
                  size="small"
                  disabled={!data.next}
                  aria-label={t("change.next")}
                  onClick={() => jump(data.next)}
                >
                  <ArrowRight className="size-4" />
                </Button>
                <span className={note} title={row.sha}>
                  {row.name}
                </span>
                <div className="ml-auto flex flex-wrap gap-1.5">
                  {data.detail.after.boxes &&
                    (["prediction", "truth", "photo"] as const).map((k) => (
                      <Button
                        key={k}
                        size="small"
                        aria-pressed={mode === k}
                        variant={mode === k ? "primary" : "default"}
                        onClick={() => setMode(k)}
                      >
                        {t(`change.${k}`)}
                      </Button>
                    ))}
                  <Button
                    size="small"
                    variant={zoom ? "primary" : "default"}
                    aria-pressed={zoom}
                    onClick={() => setZoom(!zoom)}
                  >
                    <ZoomIn className="size-4" aria-hidden />
                    2×
                  </Button>
                </div>
              </div>
              <Pictures
                key={row.sha}
                experimentId={experimentId}
                data={data}
                mode={mode}
                zoom={zoom}
              />
              {row.expected && (
                <p className="m-0 text-small">
                  <b>{t("change.forecast")}</b>　{row.expected}
                </p>
              )}
              <div className="grid grid-cols-4 gap-2 @min-[39rem]:grid-cols-8">
                {data.examples.map((item) => (
                  <button
                    type="button"
                    key={item.sha}
                    aria-pressed={item.sha === row.sha}
                    onClick={() => jump(item.sha)}
                    className={`flex cursor-pointer flex-col items-center gap-0.5 overflow-hidden rounded-md border p-1 ${item.sha === row.sha ? "border-action bg-selected ring-1 ring-action" : "border-line bg-surface hover:border-action"}`}
                  >
                    <img
                      className="h-14 w-full object-contain"
                      alt={item.name}
                      src={`/v1/experiments/${experimentId}/images/${item.sha}?width=180`}
                    />
                    <span className="flex items-center gap-1 text-xs tabular-nums">
                      <span className="min-w-0 truncate" title={item.name}>
                        {item.name}
                      </span>
                      <Dot color={colors[item.category]} />
                      {item.before} → {item.after}
                    </span>
                  </button>
                ))}
              </div>
              <details>
                <summary className="cursor-pointer text-small text-action">
                  {t("change.values")}
                </summary>
                <p className="my-1 text-xs text-muted-foreground">{t("change.key")}</p>
                <div className="grid grid-cols-2 gap-3">
                  <Details result={data.detail.before} />
                  <Details result={data.detail.after} />
                </div>
              </details>
            </>
          )}
        </>
      )}
    </section>
  );
}
