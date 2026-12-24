import { Retry } from "@/components/Retry";
import {
  accountFor,
  citedPhoto,
  photoReading,
  selectionSummary,
  scoreText,
} from "@/lib/experimentReading";
import type { ReactNode } from "react";
import { BookOpenText } from "lucide-react";
import type { TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t, when } from "@/i18n";
import { metricName } from "./TrialComparison";
import { errorText } from "@/lib/errorText";
import { go } from "@/lib/route";
import {
  atReport,
  changeSide,
  countOf,
  galleryPage,
  withSeed,
  groupPage,
  experimentPage,
  galleryReport,
  page,
  type Desk,
  type Gallery,
  type Report,
} from "@/lib/workspace";

export const panel = "min-w-0 rounded-lg border border-line bg-sheet px-3.5 py-3";
export const field =
  "min-w-0 max-w-full cursor-pointer rounded border border-line bg-sheet px-2 py-1.5 text-body font-medium text-ink disabled:cursor-default disabled:opacity-60";
export const muted = "text-small text-muted-foreground";
export const segment =
  "cursor-pointer rounded-md border border-line bg-sheet px-2.5 py-1.5 text-small text-muted-foreground hover:bg-hover aria-pressed:border-action aria-pressed:bg-selected aria-pressed:font-semibold aria-pressed:text-selected-ink";

export function ImageCounts({ desk: d, data }: { desk: Desk; data: Gallery }) {
  return (
    <div data-report-images="" className="grid grid-cols-3 gap-1.5">
      {(["fewer", "equal", "more"] as const).map((k) => {
        const n = countOf(data, k);
        return (
          <button
            key={k}
            type="button"
            disabled={!n}
            onClick={() => go(galleryPage(d, k))}
            className="flex flex-col items-start gap-1 rounded border border-line bg-surface px-2 py-1.5 text-left text-small enabled:cursor-pointer enabled:hover:border-action disabled:opacity-65"
          >
            <b
              className={
                "text-title tabular-nums " +
                (k === "more" && n ? "text-failed" : k === "fewer" ? "text-annotated-ink" : "")
              }
            >
              {t("common.images", { count: n })}
            </b>
            {t(k === "equal" ? "desk.equal" : "change." + k)}
          </button>
        );
      })}
    </div>
  );
}

export function TrialExamples({ desk: d, data }: { desk: Desk; data: Gallery }) {
  const account = accountFor(d),
    cited = citedPhoto(d);
  const readings = account?.reading?.examples.filter((e) => photoReading(d, e.image)) ?? [];
  const examples = Array.from(
    new Set([
      ...(cited ? [cited] : []),
      ...readings.map((item) => item.image),
      ...Object.keys(data.expected ?? {}),
    ]),
  );
  if (!examples.length) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2" data-examples="">
      {data.coverage && (
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-body tabular-nums">
          {(["expected", "other"] as const).map((key) => {
            const part = data.coverage![key];
            return (
              part.images > 0 && (
                <span key={key}>
                  {t(key === "expected" ? "synthesis.example" : "synthesis.other", {
                    n: part.images,
                  })}
                  　<b>{t("synthesis.errorCounts", { a: part.before, b: part.after })}</b>
                </span>
              )
            );
          })}
        </div>
      )}
      {!!Object.keys(data.expected ?? {}).length && (
        <p className={"m-0 " + muted}>{t("synthesis.imageWarning")}</p>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-3">
        {examples.map((sha) => {
          const row = data.images.find((r) => r.sha === sha);
          const note = data.expected?.[sha],
            finding = photoReading(d, sha);
          if (!row) return null;
          return (
            <button
              type="button"
              key={sha}
              data-expected={sha}
              data-cited-photo={sha === cited || undefined}
              className="flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border border-line bg-sheet p-2.5 text-left text-small leading-relaxed [overflow-wrap:anywhere] hover:border-action hover:bg-hover"
              onClick={() =>
                go(
                  { ...experimentPage(d, "output", sha), category: undefined, offset: undefined },
                  "visit",
                )
              }
            >
              <img
                loading="lazy"
                className="h-36 w-full rounded bg-backdrop object-contain"
                alt={row.name}
                src={`/v1/experiments/${d.route.experimentId}/images/${sha}?width=480`}
              />
              <span className="flex w-full flex-wrap justify-between gap-x-2">
                <span className="text-action">{row.name} ↗</span>
                <b>
                  {t("desk.nErrors", {
                    value: (row.before == null ? "" : row.before + " → ") + row.after,
                  })}
                </b>
              </span>
              {note && (
                <span>
                  <b className="mr-1.5 text-muted-foreground">{t("synthesis.expected")}</b>
                  {note}
                </span>
              )}
              {finding && (
                <span>
                  <b className="mr-1.5 text-action">
                    {t(finding.example ? "synthesis.judgment" : "desk.answer")}
                  </b>
                  {finding.text}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function nameOf(path: TrialPath) {
  return t("desk.trialName", { n: path.trial, model: path.model ?? t("desk.nMissing") });
}
function reportTitle(item: Report, paths: TrialPath[]) {
  return (
    item.title ||
    paths.find((p) => p.trial === item.trial)?.proposal?.title ||
    item.shown?.title ||
    (item.trial ? t("trial.number", { number: item.trial }) : when(item.at))
  );
}
export function ReportPicker({ desk: d }: { desk: Desk }) {
  const { report, reports, route } = d;
  if (!reports.length) return null;
  const change = (n: number) =>
    go({
      ...atReport(route.experimentId, route.tab === "gallery" ? "gallery" : "report", n),
      tiles: route.tiles,
    });
  const current = galleryReport(d);
  const showTitle = route.tab !== "report";
  if (reports.length === 1 && current)
    return (
      <span data-reports="" className="text-body font-medium">
        {t("desk.reportNo", { number: current.number })}{" "}
        {showTitle && " · " + reportTitle(current, d.paths)}
      </span>
    );
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1.5" data-reports="">
      <BookOpenText aria-hidden className="size-4 text-action" />
      <select
        className={field + (showTitle ? " w-[min(34rem,75cqw)]" : " field-sizing-content w-fit")}
        title={current ? reportTitle(current, d.paths) : t("desk.allReports")}
        aria-label={t("desk.allReports")}
        value={current ? (report?.number ?? "") : ""}
        onChange={(e) => change(Number(e.target.value))}
      >
        {!current && (
          <option value="" disabled>
            {t("desk.allReports")}
          </option>
        )}
        {[...reports].reverse().map((r) => (
          <option key={r.number} value={r.number}>
            {t("desk.reportNo", { number: r.number })}
            {r === reports.at(-1) ? " · " + t("desk.latest") : ""}{" "}
            {!showTitle && r === current ? "" : reportTitle(r, d.paths)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function SidePicker({ desk: d, side }: { desk: Desk; side: "left" | "right" }) {
  const left = side === "left";
  const label = t(left ? "desk.leftTrial" : "desk.rightTrial");
  return (
    <select
      className={
        field +
        (d.route.tab === "experiment"
          ? " w-full"
          : " w-[min(19rem,56cqw)] @min-[48rem]:w-[min(19rem,24cqw)]")
      }
      aria-label={label}
      data-side={side}
      value={left ? (d.against ?? 0) : (d.trial ?? "")}
      onChange={(e) => go(changeSide(d, side, Number(e.target.value)))}
    >
      {left && (d.route.tab === "gallery" || !d.against) && (
        <option value={0}>{t("desk.single")}</option>
      )}
      {!left && !d.trial && (
        <option value="" disabled>
          {t("desk.subject")}
        </option>
      )}
      {[...d.paths]
        .reverse()
        .filter((p) =>
          left ? p.trial !== d.trial || !!d.against : !!d.trial || p.trial !== d.against,
        )
        .map((p) => (
          <option key={p.trial} value={p.trial}>
            {nameOf(p)} {p.card.best && t("path.top")}
          </option>
        ))}
    </select>
  );
}

export function TrialPickers({ desk: d, children }: { desk: Desk; children?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2" data-pair="">
      {d.paths.length === 1 && d.trial ? (
        <span className={muted}>{nameOf(d.paths[0])}</span>
      ) : (
        (["left", "right"] as const).map((side) => (
          <label key={side} className="flex min-w-0 flex-wrap items-center gap-2">
            <span className={muted}>
              {t(side === "left" ? "desk.leftTrial" : "desk.rightTrial")}
            </span>
            <SidePicker desk={d} side={side} />
          </label>
        ))
      )}
      {children}
    </div>
  );
}

export function ReadMessage({
  desk: d,
  data,
  error,
}: {
  desk: Desk;
  data?: Gallery | null;
  error?: unknown;
}) {
  if (error)
    return (
      <p role="alert" className="text-failed">
        {errorText(error)} <Retry />
      </p>
    );
  if (!data)
    return (
      <p role="status" className={muted}>
        {t("desk.loading")}
      </p>
    );
  const missingSeed = d.route.seed != null && data.missing === "no_scored_run";
  const state = missingSeed
    ? undefined
    : data.states?.map((s) => t(`run.status.${s ?? "unended"}`));
  return (
    <section className={panel + " flex flex-wrap items-center gap-3"} data-unavailable="">
      <span>
        {data.unavailable && missingSeed
          ? t("desk.noSeed", { n: data.unavailable, seed: d.route.seed! })
          : data.unavailable
            ? t("desk.noOutput", { n: data.unavailable })
            : t(`missing.${data.missing}`)}
      </span>
      {state?.length ? (
        <b className="text-small text-muted-foreground">{[...new Set(state)].join(" · ")}</b>
      ) : null}
      {missingSeed && (
        <Button size="small" onClick={() => go(withSeed(d.route))}>
          {t("desk.representative")}
        </Button>
      )}
      {d.against && data.unavailable === d.against && (
        <Button
          size="small"
          onClick={() =>
            go(page(d.route.experimentId, d.route.tab, { trial: d.trial, against: 0 }))
          }
        >
          {t("desk.noRef")}
        </Button>
      )}
      <Button
        variant="link"
        onClick={() =>
          go(page(d.route.experimentId, "results", { trial: data.unavailable ?? d.trial }))
        }
      >
        {t("desk.records")}
      </Button>
    </section>
  );
}

export function outcomeTitle(d: Desk) {
  const { path, base } = d;
  if (!path) return;
  const from = base?.measured?.counts,
    to = path.measured?.counts;
  if (path.card.mean == null) return t("desk.noScore", { n: path.trial });
  if (!selectionSummary(d)?.compared) return;
  if (path.metric === "accuracy" && base?.trial === path.card.base && path.card.diff != null) {
    const diff = Number((path.card.diff * 100).toFixed(2));
    return t("depth.accuracyDelta", { delta: (diff > 0 ? "+" : "") + diff });
  }
  if (!from || !to || base?.measured?.count_score !== path.measured?.count_score) return;
  const delta = to.extra - from.extra;
  const lost = to.missed - from.missed;
  return [
    lost
      ? t(lost < 0 ? "desk.fewerMiss" : "desk.moreMiss", { n: Math.abs(lost) })
      : t("desk.sameMiss", { m: to.missed }),
    delta
      ? t(delta < 0 ? "desk.fewerExtra" : "desk.moreExtra", { n: Math.abs(delta) })
      : t("desk.sameExtra", { n: to.extra }),
  ].join(" · ");
}

export function SeedPicker({ desk: d, data }: { desk: Desk; data: Gallery }) {
  if (data.choices.length < 2 && d.route.seed == null && data.seeds[0] === data.seeds.at(-1))
    return null;
  return (
    <label className="flex min-w-0 flex-wrap items-center gap-2">
      <span className={muted}>{t("desk.seed")}</span>
      <select
        className={field}
        value={d.route.seed ?? ""}
        data-seed=""
        onChange={(e) =>
          go(withSeed(d.route, e.target.value === "" ? undefined : Number(e.target.value)))
        }
      >
        <option value="">
          {t("desk.representative")} ({data.seeds.join(d.route.compare ? " / " : " → ")})
        </option>
        {data.choices.map((k) => (
          <option value={k} key={k}>
            {k}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ExtraGroups({
  desk: d,
  groups,
}: {
  desk: Desk;
  groups: NonNullable<Gallery["groups"]>;
}) {
  const summary = d.route.area !== "evidence";
  const group = d.route.group;
  const open = (key: keyof typeof groups) =>
    summary
      ? go(groupPage(d, groups, key))
      : go({ ...d.route, group: group === key ? undefined : key });
  return (
    <div
      className={
        summary
          ? "flex flex-wrap items-center gap-2 text-small"
          : "mt-2 flex flex-wrap gap-2 border-t border-line pt-2"
      }
    >
      <b className={summary ? "" : "w-full"}>{t("desk.tracked")}</b>
      {(["removed", "remain", "added"] as const).map((k) => (
        <button
          key={k}
          type="button"
          data-transition={k}
          className={
            summary
              ? "cursor-pointer text-action enabled:hover:underline aria-pressed:font-semibold aria-pressed:underline aria-pressed:underline-offset-4 disabled:cursor-default disabled:text-muted-foreground"
              : segment
          }
          title={t(summary ? "desk.groupHelp" : "desk.exact")}
          aria-pressed={group === k}
          disabled={!groups[k].length}
          onClick={() => open(k)}
        >
          {t(`desk.${k}`, { n: groups[k].length })}
        </button>
      ))}
      {!summary && <span className={muted}>{t("desk.exact")}</span>}
    </div>
  );
}

export function Metrics({
  desk: d,
  brief = false,
}: {
  desk: Pick<Desk, "base" | "path">;
  brief?: boolean;
}) {
  const { base, path } = d;
  if (!path) return null;
  const old = base?.measured?.counts,
    now = path.measured?.counts;
  const averaged = path.card.scored > 1 || (base?.card.scored ?? 0) > 1;
  const metric = metricName(path.metric);
  const cell = (
    title: string,
    a: number | null | undefined,
    b: number | null | undefined,
    digits = 0,
  ) => (
    <div className="flex flex-col gap-0.5 whitespace-nowrap">
      <small className={muted}>{title}</small>
      <span className={(brief ? "text-[1.45rem]" : "text-large") + " tabular-nums"}>
        {base && (
          <span className="text-muted-foreground">
            {a == null ? "—" : brief && digits ? scoreText(path.metric, a) : a.toFixed(digits)}{" "}
            →{" "}
          </span>
        )}
        <b>
          {b == null
            ? t("desk.nMissing")
            : brief && digits
              ? scoreText(path.metric, b)
              : b.toFixed(digits)}
        </b>
      </span>
    </div>
  );
  return (
    <div
      className={brief ? "flex flex-wrap gap-x-10 gap-y-2" : "flex flex-wrap gap-x-5 gap-y-1"}
      data-metrics=""
    >
      {(old || now) && (
        <>
          {cell(t("path.missed"), old?.missed, now?.missed)}
          {cell(t("path.extra"), old?.extra, now?.extra)}
        </>
      )}
      {cell(averaged ? t("path.avg", { metric }) : metric, base?.card.mean, path.card.mean, 4)}
      <small className={muted}>
        {base
          ? t("summary.samples", { base: base.card.scored, trial: path.card.scored })
          : t("path.scored", { count: path.card.scored })}
      </small>
      {averaged &&
        (old || now) &&
        !(
          brief &&
          path.measured?.same_output_summary &&
          (!base || base.measured?.same_output_summary)
        ) && (
          <small className={muted + " w-full"}>
            {t("desk.countSeeds", {
              seeds: [
                ...(base ? [base.measured?.seed ?? "—"] : []),
                path.measured?.seed ?? "—",
              ].join(" → "),
            })}
          </small>
        )}
    </div>
  );
}
