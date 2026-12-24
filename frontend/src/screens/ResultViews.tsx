// The views of what is derived from the records (the server's facts.py) and of the trials: the
// measure's state, the data's facts, the trials, one trial's facts, a comparison and the shelf.
// Tables and values only; the drawn views come with the right's figures (step 5). Used by the
// experiment's tabs and by a set a worker showed (ObjectsScreen). What cannot be derived says
// why (missing.*), never stands in.
import { Rows } from "@/components/Rows";
import type { ReactNode } from "react";
import type {
  Estimate,
  ExperimentStatus,
  ObjectSet,
  ScoredAs,
  ScoringCard,
  ShelfModel,
  SnapshotCard,
  Trial,
} from "@/api/types";
import { metricName } from "./TrialComparison";
import { has, t } from "@/i18n";
import { seriesColor } from "@/components/charts";
import { dataOverview } from "@/lib/dataFacts";
import { sampleText, signed } from "@/lib/cards";
import { countsText, modelText, noModelsText, noteText } from "@/lib/estimate";
import { fitImagesText } from "@/lib/figures";
import { budgetText, reasonsText } from "@/lib/now";
import { scoredAsRows, scoringLabel, scoringOwners, scoringRows } from "@/lib/scoring";
import { useApi } from "@/lib/useApi";
import { go } from "@/lib/route";
import { numberText, textOf } from "@/lib/values";
import { runStateText } from "@/lib/work";

type Values = Record<string, unknown>;

const CELL = "px-2.5 py-1.5 align-top";

export function score(value: unknown): string {
  return typeof value === "number" ? value.toFixed(3) : "—";
}

function Missing({ reason }: { reason: unknown }) {
  return <p className="m-0 text-muted-foreground">{t(`missing.${String(reason)}`)}</p>;
}

/** A table; with `wrap`, only those columns wrap and the others keep to one line (a long text
 * column otherwise squeezes the short ones, Japanese breaking between any two characters). */
export function Table({
  head,
  rows,
  wrap,
}: {
  head: string[];
  rows: [string, ReactNode[]][];
  wrap?: number[];
}) {
  const fit = (i: number) => (wrap && !wrap.includes(i) ? "whitespace-nowrap" : "");
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-body">
        <thead>
          <tr className="border-b border-line text-left text-muted-foreground">
            {head.map((h, i) => (
              <th key={h} className={`${CELL} font-normal ${fit(i)}`}>
                {h ? t(h) : ""}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([key, cells]) => (
            <tr key={key} className="border-b border-line">
              {cells.map((cell, i) => (
                <td
                  key={i}
                  className={`${CELL} [overflow-wrap:anywhere] ${fit(i)} ${i === 0 ? "font-semibold" : ""}`}
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function limitsText(limits: Record<string, Values> | undefined): string {
  const entries = Object.entries(limits ?? {});
  if (!entries.length) return t("plan.none");
  return entries
    .map(([key, l]) =>
      t(typeof l.margin === "number" && l.margin < 0 ? "measure.limit.over" : "measure.limit", {
        name: t(`measure.measured.${key}`),
        value: textOf(l.value) || "—",
        limit: String(l.limit),
      }),
    )
    .join(t("text.list"));
}

/** The experiment's snapshot, for the names of the classes a scoring puts together. */
function useSnapshot(experimentId: string | null) {
  return useApi<ObjectSet<SnapshotCard>>(
    experimentId ? `/v1/experiments/${experimentId}/objects/snapshot` : null,
  ).data?.items[0];
}

/** The runs' val scores by another scoring (type scored_as): for looking only (definition 16). */
export function ScoredAsView({ experimentId, seen }: { experimentId: string; seen: ScoredAs }) {
  const snap = useSnapshot(experimentId);
  return (
    <section className="flex flex-col gap-2" aria-label={t("scoredAs.heading")}>
      <h3 className="m-0 text-body font-semibold">
        {scoringOwners(seen.scoring)
          ? t("scoredAs.headingOf", { experiments: scoringOwners(seen.scoring) })
          : t("scoredAs.heading")}
      </h3>
      <Rows rows={scoringRows(seen.scoring, snap, true)} />
      <p className="m-0 text-xs text-muted-foreground">
        {t("scoredAs.note", { metric: seen.metric, own: seen.own_metric })}
      </p>
      {seen.missing ? (
        <Missing reason={seen.missing} />
      ) : (
        <Table
          head={[
            "scoredAs.col.trial",
            "scoredAs.col.run",
            "scoredAs.col.own",
            "scoredAs.col.select",
            "scoredAs.col.watch",
            "scoredAs.col.watched",
          ]}
          rows={scoredAsRows(seen)}
        />
      )}
    </section>
  );
}

/** The scorings (type scoring): in an experiment its own and those its runs can be looked by. */
export function ScoringsView({
  experimentId,
  items,
}: {
  experimentId: string | null;
  items: ScoringCard[];
}) {
  const snap = useSnapshot(experimentId);
  return (
    <Table
      head={["scoring.title", "scoring.key"]}
      wrap={[0]}
      rows={items.map((s) => [
        s.key,
        [`${scoringLabel(s, snap)}${s.own ? t("scoring.ownMark") : ""}`, s.key],
      ])}
    />
  );
}

/** The measure's state: the metric, its images, the best trial and the runs' spread. */
export function MeasureView({ measure }: { measure: Values }) {
  const best = measure.best as Values | undefined;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="m-0 text-large">{t("measure.title")}</h2>
      <Rows
        rows={[
          [t("measure.metric"), textOf(measure.metric) || t("plan.none")],
          [t("measure.images"), t("common.images", { count: Number(measure.images) })],
          ...(best
            ? ([
                [
                  t("measure.best"),
                  t("measure.bestValue", {
                    trial: String(best.trial),
                    mean: score(best.mean),
                    gap: score(best.to_ceiling),
                  }),
                ],
                [t("measure.spread"), score(measure.largest_spread)],
                [t("measure.limits"), limitsText(best.limits as Record<string, Values>)],
              ] as [string, ReactNode][])
            : []),
        ]}
      />
      {measure.missing ? <Missing reason={measure.missing} /> : null}
    </section>
  );
}

/** The data's facts: each split's counts by class, the share shift, what was not checked. */
interface ImagesFacts {
  width: { min: number; median: number; max: number };
  height: { min: number; median: number; max: number };
  brightness: { min: number; median: number; max: number };
  same_look: { near: number; within: Record<string, number>; across: Record<string, number> };
}

/** The images' sizes and brightness, and how many groups look the same (image_facts). */
function imageRows(images: ImagesFacts | undefined): [string, string][] {
  if (!images) return [];
  const span = (s: { min: number; median: number; max: number }) =>
    t("data.span", {
      min: numberText(s.min),
      median: numberText(s.median),
      max: numberText(s.max),
    });
  const pairs = (counts: Record<string, number>, key: string) =>
    Object.entries(counts)
      .map(([where, n]) =>
        t(key, {
          where: where
            .split("-")
            .map((s) => t(`snapshot.split.${s}`))
            .join(" × "),
          count: n,
        }),
      )
      .join(t("text.list")) || t("plan.none");
  return [
    [t("data.width"), span(images.width)],
    [t("data.height"), span(images.height)],
    [t("data.brightness"), span(images.brightness)],
    [
      t("data.sameWithin", { near: images.same_look.near }),
      pairs(images.same_look.within, "data.groups"),
    ],
    [t("data.sameAcross"), pairs(images.same_look.across, "data.groups")],
  ];
}


export function EstimateView({ estimate }: { estimate: Estimate }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span>{countsText(estimate)}</span>
      {estimate.models.length === 0 && <span className="text-small">{noModelsText(estimate)}</span>}
      {estimate.models.map((m) => (
        <span key={m.model} className="text-small [overflow-wrap:anywhere]">
          {modelText(estimate, m)}
        </span>
      ))}
      <span className="text-xs text-muted-foreground">{noteText(estimate)}</span>
    </span>
  );
}

function CountBar({ count, max, series }: { count: number | null; max: number; series: number }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <span className="min-w-[4ch] shrink-0 text-right font-semibold tabular-nums">
        {count ?? "—"}
      </span>
      {count !== null && (
        <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-sm bg-line/60" aria-hidden>
          <span
            className="block h-full"
            style={{ width: `${(100 * count) / max}%`, background: seriesColor(series) }}
          />
        </span>
      )}
    </div>
  );
}

export function DataFactsView({ data, title }: { data: Values; title?: ReactNode }) {
  const { rows, classes, unit, fields, maxImages, maxLabels, perClass } = dataOverview(data);
  const images = data.images as ImagesFacts | undefined;
  const across = Object.values(images?.same_look?.across ?? {}).reduce((a, b) => a + b, 0);
  const extra = unit && unit !== "figure.axis.images";
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 [overflow-wrap:anywhere]">
        <h2 className="m-0 text-large">{title ?? t("data.title")}</h2>
        {classes.length > 0 && (
          <span>
            {classes.length === 1
              ? classes[0]
              : t(fields ? "data.fields" : "data.classes", { count: classes.length })}
          </span>
        )}
      </div>
      <table className="w-full table-fixed border-collapse text-small">
        <thead>
          <tr className="text-left text-muted-foreground">
            <th className="w-1/3 py-0.5 font-normal">{t("data.counts")}</th>
            <th className="py-0.5 pl-2 font-normal">{t("figure.axis.images")}</th>
            {extra && <th className="py-0.5 pl-2 font-normal">{t(unit)}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.split} className="border-t border-line">
              <th className="py-1 text-left font-normal [overflow-wrap:anywhere]" scope="row">
                {t(`snapshot.split.${row.split}`)}
              </th>
              <td className="py-1 pl-2">
                <CountBar count={row.images} max={maxImages} series={0} />
              </td>
              {extra && (
                <td className="py-1 pl-2">
                  {row.split === "test" ? (
                    <span className="text-xs text-muted-foreground">{t("data.hidden")}</span>
                  ) : (
                    <CountBar count={row.total} max={maxLabels} series={1} />
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <details className="min-w-0">
        <summary className="cursor-pointer text-small text-action">
          {t("data.summary")}
          {across > 0 && (
            <span className="ml-2 font-semibold text-ink">
              {t("data.across", { count: across })}
            </span>
          )}
        </summary>
        {classes.length > 1 && (
          <Table
            head={[
              fields ? "figure.axis.field" : "objects.col.class",
              ...rows.filter((r) => r.split !== "test").map((s) => `snapshot.split.${s.split}`),
            ]}
            rows={perClass.map(({ name, counts }) => [
              name,
              [name, ...counts.map((n) => String(n ?? "—"))],
            ])}
            wrap={[1, 2, 3]}
          />
        )}
        <Rows
          rows={[
            [t("data.shift"), score(data.largest_share_shift)],
            ...imageRows(images),
            [
              t("data.unchecked"),
              ((data.unchecked as string[] | undefined) ?? [])
                .map((v) => (has(`data.uncheckedItem.${v}`) ? t(`data.uncheckedItem.${v}`) : v))
                .join(t("text.list")) || t("plan.none"),
            ],
          ]}
        />
      </details>
    </section>
  );
}

/** The trials: each one's base, aim, runs and mean on the measure, a press away from its facts. */
export function TrialTable({
  experimentId,
  trials,
  measure,
}: {
  experimentId: string;
  trials: Trial[];
  measure: Values | null;
}) {
  const byTrial = new Map(
    ((measure?.trials as Values[] | undefined) ?? []).map((m) => [Number(m.trial), m]),
  );
  return (
    <Table
      head={[
        "objects.col.trial",
        "objects.col.base",
        "objects.col.aim",
        "objects.col.runs",
        "measure.mean",
        "measure.spread",
        "",
      ]}
      wrap={[2]}
      rows={trials.map((tr) => [
        tr.id,
        [
          t("trial.number", { number: tr.number }),
          tr.base ? t("trial.number", { number: tr.base }) : "—",
          tr.aim,
          tr.runs.map((r) => runStateText(r.status, r.usage?.from_checkpoint)).join(t("text.list")),
          score(byTrial.get(tr.number)?.mean),
          score(byTrial.get(tr.number)?.spread),
          <button
            key="facts"
            type="button"
            className="cursor-pointer text-action underline"
            onClick={() => go({ screen: "trial", experimentId, trial: tr.number, from: "results" })}
          >
            {t("card.open", { trial: tr.number })}
          </button>,
        ],
      ])}
    />
  );
}

/** One trial's facts: its runs, mean and spread, where the metric is lost, how it trained. */
export function FactView({ fact }: { fact: Values }) {
  const runs = (fact.runs as Values[]) ?? [];
  const lost = (fact.where_lost as Values[] | undefined) ?? [];
  const boxes = lost.some((l) => "extra" in l || "boxes_wrong" in l);
  const fit = fact.fit as Values | undefined;
  const checkpoints = (fit?.checkpoints as Values[] | undefined) ?? [];
  const mistakes = fact.mistakes as Values | undefined;
  const recordedOnly = Array.isArray(fact.not_requested) && fact.not_requested.includes("fit");
  return (
    <div className="flex flex-col gap-4">
      <Table
        head={["objects.col.runs", "objects.col.seed", "objects.col.state", "fact.valSelect"]}
        rows={runs.map((r) => [
          String(r.run),
          [
            String(r.run),
            String(r.seed),
            r.error
              ? `${runStateText(r.status, r.checkpoint)}: ${textOf(r.error).split("\n").at(-1)}`
              : runStateText(r.status, r.checkpoint),
            Object.entries((r.val_select as Record<string, number>) ?? {})
              .map(([metric, value]) => `${metricName(metric)} ${score(value)}`)
              .join(t("text.list")) || "—",
          ],
        ])}
      />
      {fact.missing ? <Missing reason={fact.missing} /> : null}
      {recordedOnly && <p className="m-0 text-xs text-muted-foreground">{t("fact.recordsOnly")}</p>}
      {fact.mean !== undefined && (
        <Rows
          rows={[
            [t("measure.mean"), score(fact.mean)],
            [t("measure.spread"), score(fact.spread)],
            [t("fact.toCeiling"), score(fact.to_ceiling)],
            [t("fact.mistakes"), textOf(mistakes?.total) || "—"],
          ]}
        />
      )}
      {lost.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-heading">{t("fact.whereLost")}</h3>
          <Table
            head={
              boxes
                ? ["objects.col.what", "fact.objects", "path.missed", "path.extra", "fact.gain"]
                : ["objects.col.what", "objects.col.images", "fact.gain"]
            }
            rows={lost.map((l) => [
              String(l.key),
              [
                String(l.key).startsWith("class.")
                  ? t("fact.lostClass", { name: String(l.class) })
                  : t("fact.lostConfusion", {
                      pair: String(l.key).split(".").slice(1).join(" → "),
                    }),
                ...(!boxes
                  ? [textOf(l.images) || "—"]
                  : l.boxes_wrong != null
                    ? [t("fact.confusedObjects", { n: Number(l.boxes_wrong) }), "—", "—"]
                    : [String(l.images), String(l.wrong), String(l.extra)]),
                score(l.gain),
              ],
            ])}
          />
        </section>
      )}
      {checkpoints.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h3 className="m-0 text-heading">{t("fact.fit")}</h3>
          <Table
            head={[
              "fact.afterSteps",
              `fact.used.${textOf(fit?.metric) || "accuracy"}`,
              `fact.holdout.${textOf(fit?.metric) || "accuracy"}`,
              "fact.valSelect",
            ]}
            rows={checkpoints.map((c) => [
              String(c.checkpoint),
              [
                textOf(c.after_steps) || "—",
                score(c.train_used),
                score(c.train_holdout),
                Object.values((c.val_select as Record<string, number>) ?? {})
                  .map(score)
                  .join(t("text.list")),
              ],
            ])}
          />
          {fitImagesText(fit?.images) && (
            <p className="m-0 text-xs">{fitImagesText(fit?.images)}</p>
          )}
        </section>
      )}
      {fit?.missing ? <Missing reason={fit.missing} /> : null}
    </div>
  );
}

/** A single run has no observed spread. The paired interval determines the verdict. */
export function ComparisonView({ comparison }: { comparison: Values }) {
  if (comparison.missing) return <Missing reason={comparison.missing} />;
  const [a, b] = comparison.numbers as number[];
  const paired = comparison.paired as { interval95: [number, number]; runs: [number, number] };
  const [lo, hi] = paired.interval95.map(signed);
  const side = (key: "a" | "b", count: number) => {
    const s = comparison[key] as { mean: number; spread: number | null };
    const mean = s.mean.toFixed(4);
    return s.spread === null
      ? t("compare.single", { mean })
      : t("compare.side", { mean, count, spread: s.spread.toFixed(4) });
  };
  return (
    <Rows
      rows={[
        [
          t("figure.axis.metric", { metric: textOf(comparison.metric) }),
          t("compare.order", { a, b }),
        ],
        [t("trial.number", { number: a }), side("a", paired.runs[0])],
        [t("trial.number", { number: b }), side("b", paired.runs[1])],
        [t("compare.diff"), signed(comparison.diff as number)],
        [t("compare.interval"), t("compare.range", { lo, hi })],
        [
          t("compare.verdict"),
          comparison.outcome ? t(`map.outcome.${textOf(comparison.outcome)}`) : t("path.unknown"),
        ],
        [t("compare.samples"), sampleText(...paired.runs)],
      ]}
    />
  );
}

/** Why a trial cannot run now, and the budget used. Whether anything moves is the experiment's
 * now (lib/now), not said here: no reason to stop is not "it goes". */
export function StatusView({ status }: { status: ExperimentStatus }) {
  return (
    <Rows
      rows={[
        [
          t("going.reasons"),
          status.reasons.length ? reasonsText(status.reasons) : t("going.noReasons"),
        ],
        [t("going.budgetTitle"), budgetText(status.budget)],
      ]}
    />
  );
}

/** The shelf: the pretrained models a program in the box can load. */
export function ShelfTable({ models }: { models: ShelfModel[] }) {
  return (
    <>
      {models.some((m) => m.as === "backbone") && (
        <p className="m-0 text-small">{t("shelf.backbone")}</p>
      )}
      {models.some((m) => m.as === "encoder" || m.as === "autoencoder") && (
        <p className="m-0 text-small">{t("shelf.features")}</p>
      )}
      <Table
        head={[
          "objects.col.name",
          "objects.col.as",
          "objects.col.params",
          "objects.col.published",
          "objects.col.px",
          "objects.col.license",
        ]}
        rows={models.map((m) => [
          m.name,
          [
            m.name,
            m.as
              ? t(`shelf.as.${m.as}`)
              : Object.values(m.uses)
                  .map((use) => t(`shelf.as.${use}`))
                  .join(t("text.list")),
            `${m.params_m}M`,
            t(`shelf.score.${m.score_of}`, { score: m.score }),
            `${m.px}px`,
            m.license,
          ],
        ])}
      />
    </>
  );
}
