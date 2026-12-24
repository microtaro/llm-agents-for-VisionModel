import { SelectionResult } from "./SelectionResult";
import { type ReactNode } from "react";
import { GitCompareArrows } from "lucide-react";
import type { ObjectSet, TrialPath, SnapshotCard, Plan } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { type Comparison, comparisonRoute } from "@/lib/comparison";
import { signed, trainingGroups } from "@/lib/cards";
import { learningWhere } from "@/lib/proposalReview";
import { errorText } from "@/lib/errorText";
import { selectedSection } from "@/lib/address";
import { MethodOverview } from "./MethodOverview";
import { Conditions } from "./Conditions";
import { PaperReferences } from "./Papers";
import { metricName } from "./TrialComparison";
import { go, type Section } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import {
  compareTrials,
  withSeed,
  experimentPage,
  followTrial,
  isBoxes,
  page,
  useGallery,
  type Desk,
} from "@/lib/workspace";
import { Dot } from "./Picture";
import { TrialLearning, useTrialTrace } from "./TrialLearning";
import { TrialBranches } from "./TrialBranches";
import { OutputComparison } from "./OutputComparison";
import {
  field,
  ExtraGroups,
  ImageCounts,
  Metrics,
  muted,
  panel,
  ReadMessage,
  TrialExamples,
  SidePicker,
} from "./WorkSelection";

function Learning({ desk: d, input }: { desk: Desk; input?: ReactNode }) {
  const { experimentId } = d.route;
  const run = d.path?.measured;
  const { read, figure, source } = useTrialTrace(d, !input || !!run?.steps);
  const split = source?.images;
  const groups = run && source?.run === run.run ? trainingGroups(run) : [];
  return (
    <>
      {read.error ? (
        <p role="alert" className="text-failed">
          {errorText(read.error)}
        </p>
      ) : run?.untrained ? (
        input ? (
          <span className={muted}>{t("desk.untrained")}</span>
        ) : (
          <SelectionResult desk={d} />
        )
      ) : !figure && (!input || run?.steps) ? (
        <p role="status">{t("desk.loading")}</p>
      ) : split && !source.untrained ? (
        <div
          data-split=""
          className="flex flex-wrap items-center gap-x-4 gap-y-2 text-small tabular-nums"
        >
          {source.seed != null && (
            <span className={muted}>{t("learn.seed", { seed: source.seed })}</span>
          )}
          <span>
            {t("review.series.train_used")} <b>{t("common.images", { count: split.used })}</b>
          </span>
          <div aria-hidden className="flex h-2 w-36 overflow-hidden rounded-full">
            <span className="bg-action" style={{ flex: split.used }} />
            <span className="bg-[var(--chart-2)]" style={{ flex: split.holdout }} />
          </div>
          <span>
            {t("review.series.train_holdout")} <b>{t("common.images", { count: split.holdout })}</b>
          </span>
          {!input && groups.length > 0 && (
            <span
              title={t("path.groupHelp")}
              className="flex flex-wrap gap-2 [overflow-wrap:anywhere]"
            >
              <span className={muted}>{t("path.initialParams")}</span>
              {groups.map((g, i) => (
                <span key={i}>
                  {g.name} <b>{g.params.toLocaleString()}</b>
                </span>
              ))}
            </span>
          )}
        </div>
      ) : figure?.missing ? (
        <span className={muted}>{t(`missing.${figure.missing}`)}</span>
      ) : null}
      {input ??
        (figure?.observation && (
          <TrialLearning
            experimentId={experimentId}
            figure={figure}
            compact
            onSeed={(n) => go(withSeed(d.route, n ?? undefined))}
          />
        ))}
    </>
  );
}

function Basis({ desk: d, path }: { desk: Desk; path: TrialPath }) {
  const id = d.route.experimentId;
  const before = path.before,
    box = path.proposal;
  const plan = useApi<Plan>(`/v1/experiments/${id}/objects/plan/${path.plan_id}`, "saved");
  const goal = !plan.previous && plan.data?.content.goal;
  const reason = box?.reason || before?.hypothesis;
  const { data, error } = useGallery(d, path.measured ? {} : null);
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {plan.error && (
        <p role="alert" className="m-0 text-failed">
          {errorText(plan.error)}
        </p>
      )}
      {goal && (
        <p className="m-0 max-w-[76em] [overflow-wrap:anywhere]">
          <b className="mr-2">{t("desk.goal")}</b>
          {goal}
        </p>
      )}
      {reason && (
        <p className="m-0 max-w-[76em] [overflow-wrap:anywhere]">
          <b className="mr-2">{t("desk.why")}</b>
          {reason}
        </p>
      )}
      <Conditions
        checks={path.checks}
        metric={path.metric}
        base={path.card.base}
        trial={path.trial}
        experimentId={id}
      />
      {path.card.interval95 && (
        <span className={muted}>
          {t("path.interval", { lo: path.card.interval95[0], hi: path.card.interval95[1] })} ·{" "}
          {t(`map.outcome.${path.card.outcome}`)}
        </span>
      )}
      {before?.expected != null && (
        <div className="flex flex-wrap items-center gap-3 tabular-nums">
          <b>{metricName(path.metric)}</b>
          <span>{t("path.expectedMean", { value: before.expected })}</span>
          <span>
            {t("desk.measuredMean", { value: path.card.mean?.toFixed(4) ?? t("desk.nMissing") })}
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        {isBoxes(path) && (
          <Button data-area="evidence" onClick={() => go({ ...d.route, area: "evidence" })}>
            {t("desk.area.evidence")}
          </Button>
        )}
        {path.sources.map((s) => (
          <Button
            key={s.trial}
            variant="link"
            onClick={() => go(page(id, "experiment", { trial: s.trial }))}
          >
            {t("desk.source", { n: s.trial })}
          </Button>
        ))}
      </div>
      {error ? (
        <p role="alert" className="text-failed">
          {errorText(error)}
        </p>
      ) : (
        data && !data.missing && <TrialExamples desk={d} data={data} />
      )}
      <details
        open={
          !path.measured ||
          path.latest?.state === "refuted" ||
          path.latest?.state === "held" ||
          undefined
        }
      >
        <summary className="mb-2 w-fit cursor-pointer text-small text-action">
          {t("desk.thoughts")}
        </summary>
        <div className="grid gap-4 @min-[48rem]:grid-cols-2">
          {[
            [t("desk.observation"), before?.hypothesis === reason ? undefined : before?.hypothesis],
            [t("desk.change"), path.card.aim],
            [t("desk.prediction"), box?.expectation ?? before?.check],
            [t("desk.interpretation"), path.latest?.result],
          ].map(
            ([title, value]) =>
              value && (
                <article key={title} className="min-w-0">
                  <h3 className="m-0 text-heading">{title}</h3>
                  <p className="m-0 mt-1 whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]">
                    {value}
                  </p>
                </article>
              ),
          )}
        </div>
      </details>
      {before && <PaperReferences thought={before} experimentId={id} />}
    </div>
  );
}

function Evidence({ desk: d }: { desk: Desk }) {
  const { data, error } = useGallery(d, { view: "evidence" });
  if (!data || data.missing) return <ReadMessage desk={d} data={data} error={error} />;
  const i = Math.min(d.route.bucket ?? 0, 4);
  const bins = data.bins;
  const max = Math.max(1, ...bins.flatMap((b) => [b.hit, b.wrong]));
  const open = (sha: string, candidate: string) =>
    go({
      ...experimentPage(d, "output", sha),
      category: undefined,
      offset: undefined,
      candidate,
      crop: true,
    });
  const group = d.route.group && data.groups ? d.route.group : undefined;
  const examples = group
    ? data.groups![group]
    : [...bins[i].examples].sort((a, b) => Number(a.mark === "hit") - Number(b.mark === "hit"));
  return (
    <div data-evidence="" className="grid gap-5 @min-[48rem]:grid-cols-2">
      <div>
        <h3 className="m-0 text-heading">
          {t("desk.relativeSize", { n: (d.against ?? d.trial)! })}
        </h3>
        <div className={"my-2 flex flex-wrap items-center gap-3 " + muted}>
          <span className="inline-flex items-center gap-1">
            <Dot color="var(--chart-2)" /> {t("path.extra")}
          </span>
          <span className="inline-flex items-center gap-1">
            <Dot color="var(--chart-3)" /> {t("desk.hit")}
          </span>
          <span>{t("desk.number")}</span>
          {data.threshold != null && <span>{t("desk.threshold", { n: data.threshold })}</span>}
        </div>
        {bins.map((row, k) => (
          <button
            type="button"
            key={k}
            aria-pressed={!group && k === i}
            onClick={() => go({ ...d.route, bucket: k, group: undefined })}
            className="grid w-full cursor-pointer grid-cols-[5.4rem_1fr_3.5rem] items-center gap-2 rounded border border-transparent px-2 py-1.5 text-left text-small tabular-nums hover:bg-hover aria-pressed:border-action aria-pressed:bg-selected"
          >
            <span>
              {k === 4
                ? t("desk.over", { n: 80 })
                : t("desk.sizeBin", { a: k * 20, b: (k + 1) * 20 })}
            </span>
            <span className="flex flex-col gap-2">
              <span
                className="h-2 rounded-r bg-[var(--chart-2)]"
                style={{ width: (row.wrong / max) * 100 + "%" }}
              />
              <span
                className="h-2 rounded-r bg-[var(--chart-3)]"
                style={{ width: (row.hit / max) * 100 + "%" }}
              />
            </span>
            <span className="flex flex-col items-end">
              <b>{row.wrong}</b>
              <b className="text-annotated-ink">{row.hit}</b>
            </span>
          </button>
        ))}
        <p className={muted}>
          {t(bins.some((b) => b.hit || b.wrong) ? "desk.measured" : "desk.noVisible")}
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <h3 className="m-0 text-heading">
          {group ? t(`desk.${group}`, { n: examples.length }) : t("desk.examples")}
        </h3>
        <div
          key={group ?? i}
          data-restore="examples"
          className="grid max-h-72 grid-cols-[repeat(auto-fill,minmax(7.6rem,1fr))] gap-2 overflow-y-auto"
        >
          {examples.map((ex) => (
            <button
              type="button"
              key={ex.sha + ex.candidate + ex.mark}
              data-example={ex.candidate}
              className="cursor-pointer rounded border border-line p-1 text-small hover:border-action"
              onClick={() => open(ex.sha, ex.candidate)}
            >
              <svg viewBox={`0 0 ${ex.size[0]} ${ex.size[1]}`} className="h-20 w-full" aria-hidden>
                <image
                  href={`/v1/experiments/${d.route.experimentId}/images/${ex.sha}?width=240`}
                  width={ex.size[0]}
                  height={ex.size[1]}
                />
                <rect
                  x={ex.box[0]}
                  y={ex.box[1]}
                  width={ex.box[2] - ex.box[0]}
                  height={ex.box[3] - ex.box[1]}
                  fill="none"
                  stroke="white"
                  strokeWidth="4"
                  vectorEffect="non-scaling-stroke"
                />
                <rect
                  x={ex.box[0]}
                  y={ex.box[1]}
                  width={ex.box[2] - ex.box[0]}
                  height={ex.box[3] - ex.box[1]}
                  fill="none"
                  stroke="var(--action)"
                  strokeWidth="2"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <span className={ex.mark === "hit" ? "text-annotated-ink" : ""}>
                {ex.before != null
                  ? ex.before.toFixed(3) + " →"
                  : t(ex.mark === "hit" ? "desk.hit" : "path.extra")}{" "}
                {ex.score.toFixed(3)}
              </span>
            </button>
          ))}
        </div>
        {!examples.length && <span className={muted}>{t("desk.noResults")}</span>}
        {data.groups && <ExtraGroups desk={d} groups={data.groups} />}
      </div>
    </div>
  );
}

function steps(p: TrialPath) {
  return p.measured?.untrained
    ? t("desk.untrained")
    : p.measured?.steps != null
      ? t("desk.steps", { n: p.measured.steps })
      : t("desk.nMissing");
}

function TrialHeader({
  desk: d,
  path,
  view,
}: {
  desk: Desk;
  path: TrialPath;
  view: (area: Section) => void;
}) {
  const area = selectedSection(d.route);
  const many = d.paths.length > 1;
  const choices = ["overview", "input", "learning", "output"] as const;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        {(many || area !== "overview") && (
          <select
            aria-label={t("desk.subject")}
            value={path.trial}
            data-selected-trial=""
            className={field + " w-fit max-w-full flex-1 basis-56"}
            onChange={(e) => go(followTrial(d, Number(e.target.value)))}
          >
            {[...d.paths].reverse().map((p) => (
              <option key={p.trial} value={p.trial}>
                {t("trial.number", { number: p.trial })} ·{" "}
                {p.proposal?.title || p.card.aim || p.model} {p.card.best && t("path.top")}
              </option>
            ))}
          </select>
        )}
        {many && (
          <Button variant="link" data-compare-trials="" onClick={() => go(compareTrials(d))}>
            <GitCompareArrows className="size-4" aria-hidden />
            {t("desk.compareTrials")}
          </Button>
        )}
      </div>
      {area !== "overview" && area !== "structure" && (
        <nav
          data-overview=""
          aria-label={t("tab.experiment")}
          className="flex flex-wrap items-center gap-x-2 border-b border-line"
        >
          {choices
            .filter((key) => key !== "learning" || !path.measured?.untrained || area === "learning")
            .map((key) => (
              <button
                key={key}
                type="button"
                aria-pressed={area === key}
                data-area={key}
                onClick={() => view(key)}
                className="cursor-pointer border-b-2 border-transparent px-2 py-2 text-body hover:bg-hover aria-pressed:border-action aria-pressed:font-semibold aria-pressed:text-action"
              >
                {t(
                  key === "overview"
                    ? "flow.method"
                    : key === "output" && isBoxes(path)
                      ? "desk.output"
                      : "desk.area." + key,
                )}
              </button>
            ))}
          {area !== "reason" && (
            <Button
              className="ml-auto"
              variant="link"
              data-area="reason"
              onClick={() => view("reason")}
            >
              {t("desk.area.reason")}
            </Button>
          )}
        </nav>
      )}
    </div>
  );
}

function PairView({ desk: d, path }: { desk: Desk; path: TrialPath }) {
  const { route, base } = d;
  const id = route.experimentId;
  const { data, error } = useGallery(d, base?.measured && path.measured ? {} : null);
  const compare = useApi<ObjectSet<Comparison>>(
    base?.card.scored && path.card.scored
      ? `/v1/experiments/${id}/objects/trial_compare?a=${path.trial}&b=${base.trial}`
      : null,
    "saved",
  );
  const pair = !compare.previous && base && compare.data?.items[0];
  const show = (p: TrialPath) => (
    <Button
      variant="link"
      size="small"
      data-follow={p.trial}
      onClick={() => go(followTrial(d, p.trial))}
    >
      {t("desk.showTrial", { n: p.trial })}
    </Button>
  );
  const side = (key: "left" | "right", p?: TrialPath) => (
    <div className="flex min-w-0 flex-col gap-2" data-choice={key}>
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <span className={muted}>{t(key === "left" ? "desk.leftTrial" : "desk.rightTrial")}</span>
        {p && show(p)}
      </div>
      <SidePicker desk={d} side={key} />
      {p && (
        <>
          <span className="truncate text-small" title={p.proposal?.title ?? p.card.aim}>
            {p.proposal?.title ?? p.card.aim}
          </span>
          <Metrics desk={{ path: p }} />
          <span className={muted}>{steps(p)}</span>
        </>
      )}
    </div>
  );
  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      data-experiment={path.trial}
      data-trial-comparison=""
    >
      <div
        className={
          panel +
          " grid grid-cols-1 gap-x-3 gap-y-2 @min-[42rem]:grid-cols-2 @min-[58rem]:grid-cols-3"
        }
        data-pair=""
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 @min-[42rem]:col-span-2 @min-[58rem]:col-span-1 @min-[58rem]:flex-col @min-[58rem]:items-start @min-[58rem]:justify-center">
          <h2 className="m-0 text-title">{t(base ? "desk.finalOutputs" : "desk.single")}</h2>
          {compare.error && (
            <span role="alert" className="text-failed">
              {errorText(compare.error)}
            </span>
          )}
          {pair &&
            (pair.missing ? (
              <span>{t(`missing.${pair.missing}`)}</span>
            ) : (
              <div className="flex flex-col gap-1 text-small tabular-nums">
                <b>
                  {metricName(pair.metric)} {signed(pair.diff)} · {t(`map.outcome.${pair.outcome}`)}
                </b>
                <span>
                  {t("compare.interval")}{" "}
                  {t("compare.range", {
                    lo: signed(pair.paired.interval95[0]),
                    hi: signed(pair.paired.interval95[1]),
                  })}
                </span>
                <span>
                  {t("summary.samples", { base: pair.paired.runs[1], trial: pair.paired.runs[0] })}
                </span>
              </div>
            ))}
          {base && data && !data.missing && (
            <>
              <span className={muted}>
                {t("desk.changes", { a: base.trial, b: path.trial })} ·{" "}
                {t("common.images", { count: data.total })}
              </span>
              <ImageCounts data={data} desk={d} />
            </>
          )}
          {error && (
            <p role="alert" className="m-0 text-failed">
              {errorText(error)}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            {base?.measured && path.measured && (
              <Button
                variant="link"
                size="small"
                data-cost=""
                onClick={() => go(comparisonRoute(id, path.trial, base.trial))}
              >
                {t("pair.plot")}
              </Button>
            )}
            {base?.measured?.steps && path.measured?.steps ? (
              <Button
                variant="link"
                size="small"
                data-curves=""
                onClick={() =>
                  go({
                    screen: "objects",
                    experimentId: id,
                    type: "figure",
                    id: null,
                    title: "",
                    where: learningWhere(path.trial, base.trial, undefined, undefined, route.seed),
                  })
                }
              >
                {t("figure.trials_curve")}
              </Button>
            ) : null}
          </div>
        </div>
        {side("left", base)}
        {side("right", path)}
      </div>
      {route.area === "evidence" ? (
        <section className={panel}>
          <Evidence desk={d} />
        </section>
      ) : (
        <OutputComparison desk={d} />
      )}
    </div>
  );
}

export function ExperimentOverview({
  desk: d,
  input,
  model,
}: {
  desk: Desk;
  input: ReactNode;
  model: ReactNode;
}) {
  const { route, path, trial } = d;
  const snapshot = useApi<ObjectSet<SnapshotCard>>(
    route.compare ? null : `/v1/experiments/${d.route.experimentId}/objects/snapshot`,
  );
  const counts = snapshot.previous ? undefined : snapshot.data?.items[0]?.counts;
  const id = route.experimentId,
    area = selectedSection(route);
  if (!path || !trial)
    return (
      <section className={panel}>
        <p>{t(d.paths.length ? "desk.noSubject" : "trial.none")}</p>
        {d.paths.length > 0 && (
          <TrialBranches experimentId={id} paths={d.paths} select={(n) => go(followTrial(d, n))} />
        )}
        <Button variant="link" onClick={() => go(page(id, "purpose"))}>
          {t("tab.purpose")}
        </Button>
        <div className="mt-3">{area === "structure" ? model : input}</div>
      </section>
    );
  if (route.compare) return <PairView desk={d} path={path} />;
  const view = (next: Section) => {
    if (next === "overview")
      return go(
        page(id, "experiment", {
          trial,
          area: next,
          report: route.report,
          seed: route.seed,
          image: route.image,
        }),
        "select",
      );
    if (next !== area)
      go({
        ...route,
        trial,
        area: next,
        depth: undefined,
        part: undefined,
        step: undefined,
        group: next === "evidence" || next === "reason" ? undefined : route.group,
      });
  };
  return (
    <div
      className="flex min-w-0 flex-col gap-3 [@media(max-height:850px)]:gap-1.5"
      data-experiment={trial}
    >
      <TrialHeader desk={d} path={path} view={view} />
      {snapshot.error && (
        <p role="alert" className="m-0 text-failed">
          {errorText(snapshot.error)}
        </p>
      )}
      {area === "overview" ? (
        <MethodOverview desk={d} counts={counts} />
      ) : area === "output" ? (
        <OutputComparison desk={d} />
      ) : (
        <section className={panel + " flex flex-col gap-3"} data-section={area}>
          {(area === "evidence" || area === "reason") && (
            <h2 className="m-0 text-large">{t(`desk.area.${area}`)}</h2>
          )}
          {area === "input" ? (
            <Learning desk={d} input={input} />
          ) : area === "structure" ? (
            model
          ) : area === "learning" ? (
            <Learning desk={d} />
          ) : area === "evidence" ? (
            <Evidence desk={d} />
          ) : (
            <Basis desk={d} path={path} />
          )}
        </section>
      )}
      {d.paths.length > 1 && (
        <details data-tree="">
          <summary className="w-fit cursor-pointer py-1.5 text-small text-action">
            {t("synthesis.sources")}
          </summary>
          <TrialBranches
            experimentId={id}
            paths={d.paths}
            trial={trial}
            select={(n) => go(followTrial(d, n))}
          />
        </details>
      )}
      <details data-records="">
        <summary className="w-fit cursor-pointer text-small text-action">
          {t("desk.trialRecords")}
        </summary>
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          {isBoxes(path) && area !== "evidence" && area !== "reason" && (
            <Button
              variant="link"
              size="small"
              data-area="evidence"
              onClick={() => view("evidence")}
            >
              {t("desk.area.evidence")}
            </Button>
          )}
          <Button
            variant="link"
            size="small"
            onClick={() => go({ screen: "trial", experimentId: id, trial, from: "experiment" })}
          >
            {t("desk.notes")}
          </Button>
          <Button variant="link" size="small" onClick={() => go(page(id, "history", { trial }))}>
            {t("desk.branches")}
          </Button>
          <Button variant="link" size="small" onClick={() => go(page(id, "results", { trial }))}>
            {t("desk.records")}
          </Button>
        </div>
      </details>
    </div>
  );
}
