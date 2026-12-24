import { usePlanHistory } from "@/lib/planVersions";
import { PaperReferences } from "./Papers";
import { useState } from "react";
import { ArrowRight, ChevronDown, Goal, GitBranch, Target } from "lucide-react";
import type { EditHighlight, EditValue, Thought, TrialPath, TrialEffect } from "@/api/types";
import { signed } from "@/lib/cards";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import {
  reviewBaseline,
  byInterval,
  ideaWhere,
  nextIdeas,
  proposalWhere,
  type Review,
} from "@/lib/proposalReview";
import { go, showPath } from "@/lib/route";
import { Assessment } from "@/components/Assessment";
import { Conditions } from "./Conditions";
import { metricName } from "./TrialComparison";

export function openProposal(
  experimentId: string,
  id: string,
  target?: ReturnType<typeof proposalWhere>,
) {
  go({
    screen: "objects",
    experimentId,
    id: null,
    type: "figure",
    title: t("edit.proposal"),
    where: target ?? proposalWhere(id),
  });
}

export function openThought(experimentId: string, thought: Thought) {
  go({
    screen: "objects",
    experimentId,
    id: null,
    type: "thought",
    title: t("thought.number", { number: thought.number }),
    where: ideaWhere(thought),
  });
}

export function ProposalGoal({
  review,
  experimentId,
  base,
  archived,
}: {
  review: Review;
  experimentId: string;
  base: number | null;
  archived: boolean;
}) {
  const { version } = usePlanHistory();
  const { goal, plan, target, metric, later, limits, thought } = review;
  const baseline = reviewBaseline(review, base);
  const estimate =
    thought?.expected?.toFixed(4) ??
    (review.expected === "up" ? "↑" : review.expected === "down" ? "↓" : null);
  const [expanded, setExpanded] = useState(false);
  const text = "flex flex-wrap items-baseline gap-1";
  return (
    <section
      data-goal=""
      className="flex min-w-0 flex-col gap-1 border-y border-line py-1.5 text-small"
    >
      {goal && (
        <div className="flex min-w-0 items-start gap-2">
          <Goal aria-hidden className="mt-0.5 size-4 shrink-0 text-action" />
          {plan && !archived && (
            <Button
              variant="link"
              className="shrink-0 text-xs"
              onClick={() =>
                go({
                  screen: "objects",
                  experimentId,
                  type: "plan",
                  where: {},
                  id: String(plan),
                  title: t("versions.plan", { id: version(plan) }),
                })
              }
            >
              {t("versions.plan", { id: version(plan) })}
            </Button>
          )}
          <button
            type="button"
            className="flex min-w-0 flex-1 cursor-pointer items-start gap-1 text-left text-small [overflow-wrap:anywhere]"
            title={goal}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            <span className={expanded ? "" : "line-clamp-2"}>{goal}</span>
            <ChevronDown
              className={`ml-auto size-4 shrink-0 ${expanded ? "rotate-180" : ""}`}
              aria-hidden
            />
          </button>
        </div>
      )}
      <div
        data-forecast=""
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums"
      >
        <b>{metricName(metric)}</b>
        {target != null && <span>{t("review.goalScore", { value: target })}</span>}
        {baseline != null && base != null && (
          <span className={text}>
            {t("trial.number", { number: base })}
            <b className="text-body">{baseline.toFixed(4)}</b>
          </span>
        )}
        {estimate && (
          <>
            {baseline != null && (
              <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
            )}
            <span className="flex items-baseline gap-1 rounded border border-dashed border-action/60 px-2 text-action">
              {t("review.estimate")}
              <b className="text-body">{estimate}</b>
            </span>
          </>
        )}
        {later && (
          <>
            <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
            <Button
              disabled={archived}
              variant="link"
              className="text-xs"
              onClick={() => showPath(experimentId, later.trial)}
            >
              {t(later.mean == null ? "review.trialStatus" : "review.result", {
                trial: later.trial,
              })}{" "}
              {later.mean != null && <b className="text-body">{later.mean.toFixed(4)}</b>}
            </Button>
            {later.outcome !== "first" && (
              <span
                title={t(`map.outcome.${later.outcome}`)}
                className="rounded bg-track px-1.5 py-0.5 font-semibold"
              >
                {later.outcome === "within"
                  ? t("review.uncertain")
                  : later.outcome === "better" || later.outcome === "worse"
                    ? t(`summary.${later.outcome}`)
                    : t(`map.outcome.${later.outcome}`)}
              </span>
            )}
          </>
        )}
        {limits?.latency_ms != null && <span>{t("review.latency", { n: limits.latency_ms })}</span>}
        {limits?.memory_mb != null && <span>{t("review.memory", { n: limits.memory_mb })}</span>}
      </div>
    </section>
  );
}

/** The version used for the proposal. A later conclusion is shown with the result. */
export function Hypothesis({
  review,
  experimentId,
  archived,
}: {
  review: Review;
  experimentId: string;
  archived: boolean;
}) {
  const { thought, scope } = review;
  const [expanded, setExpanded] = useState(false);
  if (!thought && !scope?.changes.length && !scope?.declined) return null;
  const declined = scope?.declined;
  const citation = thought?.candidate?.curve ?? thought?.candidate?.basis;
  const cited =
    citation && review.sources.some((s) => s.trial === citation.trial && s.call === citation.call);
  return (
    <section
      data-hypothesis=""
      className="flex min-w-0 flex-col gap-1.5 border-l-2 border-action bg-sheet px-2.5 py-2 text-small"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {cited && citation && (
          <>
            <Button
              variant="link"
              size="small"
              disabled={archived}
              onClick={() =>
                go({
                  screen: "objects",
                  experimentId,
                  type: "agent_call",
                  id: null,
                  where: { call: citation.call },
                  title: t("archive.number", { id: citation.call }),
                })
              }
            >
              {t("review.basis", { trial: citation.trial, call: citation.call })}
            </Button>
            <ArrowRight className="size-3.5" aria-hidden />
          </>
        )}
        {thought && <b>{t("review.hypothesis", { number: thought.number })}</b>}
        {scope?.changes.map((k) => (
          <span
            className={`rounded border px-1.5 py-0.5 ${scope.outside.includes(k) ? "border-processing text-processing-ink" : "border-line bg-surface"}`}
            key={k}
          >
            {t(`plan.changeable.${k}`)}
            {scope.outside.includes(k) && <b> · {t("review.outside")}</b>}
          </span>
        ))}
        {scope?.reason === "delegated" && (
          <span className="text-muted-foreground">{t("review.inScope")}</span>
        )}
        {declined && (
          <Button
            variant="link"
            size="small"
            disabled={archived}
            onClick={() => openProposal(experimentId, declined.id)}
          >
            {t("review.declined")}
          </Button>
        )}
      </div>
      {thought && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex min-w-0 cursor-pointer items-start gap-1 text-left [overflow-wrap:anywhere]"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className={expanded ? "" : "line-clamp-3"}>{thought.hypothesis}</span>
            {expanded && (
              <span className="text-muted-foreground">
                {t("thought.check", { check: thought.check })}
              </span>
            )}
          </span>
          <ChevronDown
            className={`mt-0.5 size-4 shrink-0 text-action ${expanded ? "rotate-180" : ""}`}
            aria-hidden
          />
        </button>
      )}
      {thought && <PaperReferences experimentId={experimentId} thought={thought} />}
    </section>
  );
}

export function Criterion({
  review,
  base,
  experimentId,
}: {
  review: Review;
  base: number | null;
  experimentId?: string;
}) {
  const candidate = review.thought?.candidate;
  const aim = candidate?.criterion || review.expectation || review.thought?.check;
  if (!aim && !review.checks?.length) return null;
  return (
    <section
      className="flex min-w-0 flex-col gap-1 text-small [overflow-wrap:anywhere]"
      data-criterion=""
    >
      {candidate && (
        <span>
          <b className="mr-1.5 text-xs text-muted-foreground">{t("review.aim")}</b>
          {candidate.aim}
        </span>
      )}
      <b className="inline-flex items-center gap-1 text-xs text-action">
        <Target className="size-4" aria-hidden />
        {t("review.criterion")}
      </b>
      {aim && <span>{aim}</span>}
      <Conditions
        experimentId={experimentId}
        checks={review.checks}
        metric={review.metric}
        base={base}
        trial={review.later?.trial}
      />
      {candidate && (
        <span className="text-xs">
          <b className="mr-1.5 text-muted-foreground">{t("review.risk")}</b>
          {candidate.risk}
        </span>
      )}
    </section>
  );
}

export function RelatedIdeas({
  review,
  experimentId,
  archived,
}: {
  review: Review;
  experimentId: string;
  archived: boolean;
}) {
  if (!review.related.length) return null;
  const { same, others } = byInterval(review);
  const button = (thought: Thought) => (
    <button
      key={thought.id}
      type="button"
      disabled={archived}
      onClick={() => openThought(experimentId, thought)}
      className="flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded border border-line bg-sheet p-2 text-left text-small [overflow-wrap:anywhere] hover:border-action"
    >
      <span className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-action">
          {t("thought.number", { number: thought.number })} ›
        </span>
        <b className="text-xs">
          <Assessment thought={thought} />
        </b>
        <span className="line-clamp-2">{thought.candidate?.change || thought.hypothesis}</span>
      </span>
      {(thought.result || thought.candidate?.risk) && (
        <span className="line-clamp-2 text-xs text-muted-foreground">
          {thought.result || thought.candidate?.risk}
        </span>
      )}
    </button>
  );
  return (
    <>
      {same.length > 0 && (
        <div data-same-interval="" className="flex flex-col gap-1">
          <b className="text-xs">{t("review.sameInterval", { n: same.length })}</b>
          <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,17rem),1fr))] gap-1.5">
            {same.slice(0, 3).map(button)}
          </div>
          {same.length > 3 && (
            <details>
              <summary className="cursor-pointer text-small text-action">
                {t("review.more", { n: same.length - 3 })}
              </summary>
              <div className="mt-1 flex flex-col gap-1">{same.slice(3).map(button)}</div>
            </details>
          )}
        </div>
      )}
      {others.length > 0 && (
        <details className="min-w-0 text-small" data-related="">
          <summary className="cursor-pointer text-action">
            {t("review.related", { n: others.length })}
          </summary>
          <div className="mt-1.5 flex flex-col gap-1.5">{others.map(button)}</div>
        </details>
      )}
    </>
  );
}

function ShortValue({ value }: { value: EditValue }) {
  if (value === null) return <span className="text-muted-foreground">{t("edit.none")}</span>;
  if (typeof value === "object") {
    return (
      <b className="inline-flex items-center gap-1">
        {value.kind}
        {value.inputs && value.outputs && (
          <span className="rounded border border-action/40 px-1 font-semibold text-action">
            {value.inputs} → {value.outputs}
          </span>
        )}
        {value.layers && t("net.count", { count: value.layers })}
      </b>
    );
  }
  return <b className="min-w-0 truncate">{String(value)}</b>;
}

function Highlight({ change }: { change: EditHighlight }) {
  const { before, after } = change;
  const named =
    change.kind === "group" && change.target ? `${change.target}.${change.field}` : change.field;
  return (
    <span
      data-highlight=""
      className="flex w-full min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums"
    >
      <span className="min-w-0 truncate text-muted-foreground">{named}</span>
      {before === null ? (
        <span className="font-semibold text-action">{t("net.added")}</span>
      ) : (
        <>
          <ShortValue value={before} />
          <ArrowRight className="size-3 shrink-0" aria-hidden />
        </>
      )}
      <ShortValue value={after} />
    </span>
  );
}

function Effect({ effect, metric }: { effect: TrialEffect; metric: string }) {
  if (effect.running)
    return <span className="text-xs text-processing-ink">{t("map.outcome.going")}</span>;
  const [before, after] = effect.counts;
  const name = metricName(metric);
  const tone =
    effect.outcome === "better"
      ? "text-annotated-ink"
      : effect.outcome === "worse"
        ? "text-failed"
        : "text-ink";
  const hint = effect.interval95
    ? t("path.interval", { lo: signed(effect.interval95[0]), hi: signed(effect.interval95[1]) })
    : t(`map.outcome.${effect.outcome}`);
  return (
    <span
      data-effect={effect.trial}
      className="mt-0.5 flex w-full min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5 border-t border-line pt-1 text-xs tabular-nums"
    >
      <span className="inline-flex flex-wrap items-baseline gap-x-1" title={hint}>
        {effect.diff != null ? (
          <>
            <span>{name}</span>
            <b className={tone}>{signed(effect.diff)}</b>
            {effect.outcome === "within" && (
              <span className="text-muted-foreground">{t("summary.unknown")}</span>
            )}
          </>
        ) : effect.outcome === "first" && effect.mean != null ? (
          <b>
            {name} {effect.mean.toFixed(4)}
          </b>
        ) : (
          hint
        )}
      </span>
      {before &&
        after &&
        (["missed", "extra"] as const).map((k) => (
          <span
            key={k}
            title={
              effect.count_score != null
                ? t("condition.count", { n: effect.count_score })
                : undefined
            }
            className="inline-flex flex-wrap items-baseline gap-1"
          >
            <span>{t(`path.${k}`)}</span>
            <b className="whitespace-nowrap">
              {before[k]} → {after[k]}
            </b>
          </span>
        ))}
    </span>
  );
}

export function NextIdeas({
  path,
  experimentId,
  linked = [],
  reopen,
}: {
  path: TrialPath;
  experimentId: string;
  linked?: number[];
  reopen?: Record<string, ReturnType<typeof proposalWhere>>;
}) {
  const { proposals, ideas } = nextIdeas(path);
  const [all, setAll] = useState(false);
  const options = [
    ...proposals.map(({ proposal: p, trial, base, highlights, effect }) => ({
      highlights,
      effect,
      key: p.id,
      linked: p.write != null && linked.includes(p.write),
      title: p.title,
      live: p.waiting,
      state:
        trial != null
          ? base != null
            ? t("change.link", { before: base, after: trial })
            : t("review.used", { trial })
          : [
              t(`work.box.state.${p.state}`),
              base != null && base !== path.trial ? t("review.fromTrial", { trial: base }) : null,
            ]
              .filter(Boolean)
              .join(" · "),
      carry: !!reopen?.[p.id],
      open: () => openProposal(experimentId, p.id, reopen?.[p.id]),
    })),
    ...ideas.map((thought) => ({
      highlights: undefined,
      effect: undefined,
      carry: false,
      key: thought.id,
      linked: linked.includes(thought.id),
      title: thought.candidate?.change || thought.hypothesis,
      live: false,
      state: <Assessment thought={thought} />,
      open: () => openThought(experimentId, thought),
    })),
  ].sort((a, b) => Number(b.linked) - Number(a.linked));
  if (!options.length) return null;
  return (
    <section className="flex min-w-0 flex-col gap-1" data-ideas="">
      <div className="flex items-center gap-1.5">
        <GitBranch className="size-4 text-action" aria-hidden />
        <b className="text-xs">
          {t("review.options", { trial: path.trial, count: options.length })}
        </b>
        {options.length > 3 && (
          <Button variant="link" className="ml-auto text-xs" onClick={() => setAll(!all)}>
            {t(all ? "review.less" : "review.more", { n: options.length - 3 })}
          </Button>
        )}
      </div>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-1.5">
        {(all ? options : options.slice(0, 3)).map((opt) => (
          <button
            key={opt.key}
            type="button"
            onClick={opt.open}
            data-matches-range={opt.linked ? opt.key : undefined}
            data-reopen={opt.carry ? opt.key : undefined}
            title={opt.title}
            className={`flex min-w-0 cursor-pointer flex-col gap-0.5 rounded border px-2 py-1.5 text-left hover:border-action ${opt.live ? "border-action/50 bg-selected" : "border-line bg-surface"}`}
          >
            <span className="flex w-full items-center justify-between gap-1 text-xs font-semibold text-action">
              {opt.state}{" "}
              {opt.carry && !opt.linked && <span className="text-ink">{t("learn.carry")}</span>}
              {opt.linked && (
                <span className="inline-flex items-center gap-1 text-ink">
                  <Target className="size-3.5" aria-hidden />
                  {t("learn.usedHere")}
                </span>
              )}{" "}
              <ArrowRight className="size-3.5" aria-hidden />
            </span>
            <span className="line-clamp-2 text-small [overflow-wrap:anywhere]">{opt.title}</span>
            {opt.highlights?.map((change, i) => (
              <Highlight key={i} change={change} />
            ))}
            {opt.effect && <Effect effect={opt.effect} metric={path.metric} />}
          </button>
        ))}
      </div>
    </section>
  );
}
