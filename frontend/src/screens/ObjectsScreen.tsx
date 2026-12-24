import { usePlanHistory } from "@/lib/planVersions";
// A set of one type a worker showed, on the right of its experiment (annotation's
// screens/ObjectsScreen.tsx): the set's name, how many, the conditions in words, and a table of
// its things in the type's columns. The ways of showing are the screen's, fixed per type; a
// worker never makes a screen.
import { openPapers } from "@/lib/papers";
import { PaperPanel } from "./Papers";
import { ProposalChart } from "./ProposalChart";
import type { Idea, Evidence } from "@/lib/proposalReview";
import { editName, type Program } from "@/lib/program";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type {
  AgentCall,
  Adoption,
  Decision,
  Estimate,
  Experiment,
  ExperimentNow,
  ExperimentStatus,
  Note,
  ObjectSet,
  ObjectType,
  Paper,
  Plan,
  Proposal,
  ScoredAs,
  ScoringCard,
  SettingsChange,
  ShelfModel,
  Shown,
  SnapshotCard,
  Thought,
  Trial,
  TrialCard,
  TrialPath,
} from "@/api/types";
import { has, t, when } from "@/i18n";
import { actorName } from "@/lib/actors";
import { errorText } from "@/lib/errorText";
import { calledName } from "@/lib/library";
import { FIELD_VALUES, readState } from "@/lib/objectTypes";
import { backTitle, go, whereQuery, type Route } from "@/lib/route";
import { proposedPlanRows } from "@/lib/planVersions";
import { DecisionHistory, ProposalRecord } from "./DecisionHistory";
import { PlanProposal, PlanVersions } from "./PlanVersions";
import { useApi } from "@/lib/useApi";
import { toLineOfBox } from "@/lib/viewState";
import { textOf } from "@/lib/values";
import { runStateText } from "@/lib/work";
import { figureTitle, useTaskAxes } from "@/lib/figures";
import type { LookingAt } from "@/lib/talk";
import { RunValues, type RunValue } from "./RunValues";
import { CallView } from "./CallView";
import { FigureView } from "./FigureView";
import type { Changes } from "@/lib/imageChanges";
import { ImageChanges } from "./ImageChanges";
import { NowView } from "./NowView";
import {
  DataFactsView,
  EstimateView,
  FactView,
  MeasureView,
  ScoredAsView,
  ScoringsView,
  ShelfTable,
  StatusView,
} from "./ResultViews";
import { type SettingRow, SettingsRead } from "./SettingsRead";
import { ThoughtList } from "./Thoughts";
import { CompareTrials } from "./CompareTrials";
import type { Comparison } from "@/lib/comparison";
import { TrialPathView } from "./TrialPathView";
import { CardList } from "./TrialCards";

const CELL = "px-2.5 py-1.5 align-top";

/** The conditions in words ("State: open · Worker: steward"); a yes/no field is its words
 * alone, a known value its own word. */
export function conditions(where: Shown["where"]): string {
  return Object.entries(where)
    .map(([key, value]) => {
      const own = FIELD_VALUES[key];
      if (own) return own(String(value));
      if (value === true || value === "true") return t(`object.where.${key}`);
      if (value === false || value === "false")
        return t("object.where.not", { what: t(`object.where.${key}`) });
      const text = Array.isArray(value) ? value.join(t("text.list")) : String(value);
      const word = `object.value.${key}.${text}`;
      return `${t(`object.where.${key}`)}: ${has(word) ? t(word) : text}`;
    })
    .join(" · ");
}

function Table({ head, rows }: { head: string[]; rows: [string, ReactNode[]][] }) {
  return (
    <div className="max-w-full overflow-x-auto">
      <table className="w-full border-collapse text-body">
        <thead>
          <tr className="border-b border-line text-left text-muted-foreground">
            {head.map((h) => (
              <th key={h} className={`${CELL} font-normal`}>
                {t(h)}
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
                  className={`${CELL} [overflow-wrap:anywhere] ${i === 0 ? "font-semibold" : ""}`}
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

/** A score in a table: the task metric's value to three places. */
function scoreText(value: number | undefined): string {
  return value === undefined ? "—" : value.toFixed(3);
}

/** A set as its type's table. */
function Items({
  experimentId,
  type,
  items,
  proposal,
  history,
}: {
  history?: boolean;
  proposal?: string;
  experimentId: string;
  type: ObjectType;
  items: unknown[];
}) {
  switch (type) {
    case "thought": {
      const thought = items[0] as Idea | undefined;
      if (thought?.evidence && items.length === 1)
        return (
          <div className="@container">
            <div
              className="grid min-w-0 gap-3 rounded-md border border-line bg-surface p-2 @min-[45rem]:grid-cols-2"
              data-idea-view=""
            >
              <ProposalChart
                experimentId={experimentId}
                archived={false}
                review={{ ...thought.evidence, thought }}
              />
              <ThoughtList thoughts={[thought]} experimentId={experimentId} />
            </div>
          </div>
        );
      return <ThoughtList thoughts={items as Thought[]} experimentId={experimentId} />;
    }
    case "trial_path":
      return (
        <div className="flex min-w-0 flex-col gap-3">
          {(items as TrialPath[]).map((path) => (
            <TrialPathView key={path.trial} experimentId={experimentId} path={path} />
          ))}
        </div>
      );
    case "trial_card":
      return <CardList cards={items as TrialCard[]} />;
    case "settings":
      return <SettingsRead items={items as SettingRow[]} />;
    case "experiment":
      return (
        <Table
          head={["objects.col.name", "plan.item.goal", "objects.col.snapshot", "objects.col.when"]}
          rows={(items as Experiment[]).map((e) => [
            e.id,
            [calledName(e), e.plan.goal || "—", e.snapshot_id, when(e.created_at)],
          ])}
        />
      );
    case "snapshot":
      return (
        <Table
          head={["objects.col.snapshot", "snapshot.form", "objects.col.images"]}
          rows={(items as SnapshotCard[]).map((s) => [
            s.id,
            [
              s.id,
              s.error ?? t(`snapshot.form.${s.form}`),
              s.counts ? Object.values(s.counts).reduce((sum, n) => sum + n, 0) : "—",
            ],
          ])}
        />
      );
    case "plan":
      return <PlanVersions experimentId={experimentId} plans={items as Plan[]} history={history} />;
    case "decision":
      return <DecisionHistory experimentId={experimentId} decisions={items as Decision[]} />;
    case "proposal":
      if (items.length === 1 && (items[0] as Proposal).args) {
        const box = items[0] as Proposal;
        return proposedPlanRows(box).length ? (
          <PlanProposal box={box} experimentId={experimentId} />
        ) : (
          <ProposalRecord box={box} />
        );
      }
      return (
        <Table
          head={["decision.list.col.title", "objects.col.state", "decision.list.col.made", ""]}
          rows={(items as Proposal[]).map((p) => [
            p.id,
            [
              <button
                key="proposal"
                type="button"
                className="cursor-pointer text-left text-action underline"
                onClick={() =>
                  go({
                    screen: "objects",
                    type: "proposal",
                    experimentId,
                    id: p.id,
                    where: {},
                    title: t("record.proposal"),
                  })
                }
              >
                {p.title}
              </button>,
              t(`work.box.state.${p.state}`),
              when(p.created_at),
              <button
                key="line"
                type="button"
                className="cursor-pointer text-action underline"
                onClick={() => toLineOfBox(p)}
              >
                {t("experiment.waiting.toLine")}
              </button>,
            ],
          ])}
        />
      );
    case "trial":
      return (
        <Table
          head={["objects.col.trial", "objects.col.base", "objects.col.aim", "objects.col.runs"]}
          rows={(items as Trial[]).map((tr) => [
            tr.id,
            [
              t("trial.number", { number: tr.number }),
              tr.base ? t("trial.number", { number: tr.base }) : "—",
              tr.aim,
              tr.runs
                .map((r) => runStateText(r.status, r.usage?.from_checkpoint))
                .join(t("text.list")),
            ],
          ])}
        />
      );
    case "run":
    case "run_evaluation":
      return <RunValues items={items as RunValue[]} />;
    case "shelf_model":
      return <ShelfTable models={items as ShelfModel[]} />;
    case "figure":
      return (
        <FigureView
          hideTitle
          experimentId={experimentId}
          figure={items[0] as Record<string, unknown>}
        />
      );
    case "experiment_adoption":
      return (
        <Table
          head={["objects.col.trial", "objects.col.runs", "objects.col.scores"]}
          rows={(items as Adoption[]).map((a) => [
            String(a.trial),
            [
              t("trial.number", { number: a.trial }),
              String(a.run),
              Object.entries(a.test.task)
                .map(([metric, value]) => `${metric} ${scoreText(value)}`)
                .join(t("text.list")),
            ],
          ])}
        />
      );
    case "experiment_status":
      return <StatusView status={items[0] as ExperimentStatus} />;
    case "experiment_now":
      return <NowView now={items[0] as ExperimentNow} />;
    case "scoring_state":
      return <MeasureView measure={items[0] as Record<string, unknown>} />;
    case "data_facts":
      return <DataFactsView data={items[0] as Record<string, unknown>} />;
    case "estimate":
      return <EstimateView estimate={items[0] as Estimate} />;
    case "trial_facts":
      return <FactView fact={items[0] as Record<string, unknown>} />;
    case "trial_compare":
      return <CompareTrials experimentId={experimentId} comparison={items[0] as Comparison} />;
    case "scoring_other":
      return <ScoredAsView experimentId={experimentId} seen={items[0] as ScoredAs} />;
    case "scoring":
      return <ScoringsView experimentId={experimentId} items={items as ScoringCard[]} />;
    case "agent_call":
      return (
        <CallView experimentId={experimentId} calls={items as AgentCall[]} proposal={proposal} />
      );
    case "settings_history":
      return (
        <Table
          head={["objects.col.setting", "objects.col.change", "objects.col.by", "objects.col.when"]}
          rows={(items as SettingsChange[]).map((c) => [
            `${c.key}@${c.at}`,
            [
              t(`settings.${c.key}`),
              t("objects.change", { before: textOf(c.before), after: textOf(c.after) }),
              actorName(c.by),
              when(c.at),
            ],
          ])}
        />
      );
    case "note":
      return (
        <Table
          head={["objects.col.note", "objects.col.by", "objects.col.when"]}
          rows={(items as Note[]).map((n) => [
            String(n.id),
            [n.text, actorName(n.agent ? `agent:${n.agent}` : null), when(n.created_at)],
          ])}
        />
      );
  }
}

type Objects = Extract<Route, { screen: "objects" }>;

export function useObjectView(route: Objects | null) {
  const { version } = usePlanHistory();
  const axes = useTaskAxes(route?.experimentId ?? null);
  const query = new URLSearchParams(whereQuery(route?.where ?? {})).toString();
  const found = useApi<ObjectSet>(
    route
      ? `/v1/experiments/${route.experimentId}/objects/${route.type}${route.id ? `/${encodeURIComponent(route.id)}` : ""}${query ? `?${query}` : ""}`
      : null,
  );
  const items: unknown[] =
    readState(found) !== "ready" ? [] : route?.id ? [found.data] : (found.data?.items ?? []);
  const pair = route?.type === "trial_changes" ? (items[0] as Changes | undefined) : undefined;
  const figure =
    route?.type === "figure" ? (items[0] as Record<string, unknown> | undefined) : undefined;
  const program =
    figure?.name === "trial_program" && figure.proposal ? (items[0] as Program) : undefined;
  const thought = route?.type === "thought" ? (items[0] as Idea | undefined) : undefined;
  const evidence =
    program?.review ?? thought?.evidence ?? (figure?.observation as Evidence | undefined);
  const focus = evidence?.point;
  const selectedSeed = evidence?.sources.find(
    (row) => row.trial === focus?.trial && row.call === focus.call,
  )?.seed;
  const edit = (program?.edits ?? program?.initial)?.find((e) => e.id === program?.edit);
  const pointTitle =
    focus && evidence?.series
      ? evidence.from_point
        ? t("learn.selection", {
            trial: focus.trial,
            from: evidence.from_point.step,
            to: focus.step,
            series: t(`review.series.${evidence.series}`),
          })
        : t("review.pointTitle", {
            trial: focus.trial,
            step: focus.step,
            series: t(`review.series.${evidence.series}`),
          })
      : "";
  const heading = route
    ? (pointTitle
        ? [
            thought ? t("thought.number", { number: thought.number }) : "",
            pointTitle,
            selectedSeed != null ? t("learn.seed", { seed: selectedSeed }) : "",
            edit ? editName(edit) : "",
          ]
            .filter(Boolean)
            .join(" · ")
        : "") ||
      (route.type === "plan" ? backTitle(route, version) : route.title) ||
      (route.type === "paper" && route.where.part && items.length === 1
        ? (items[0] as Paper).title + " · " + t("paper.part", { n: Number(route.where.part) })
        : "") ||
      (route.type === "trial_compare" && route.where.a && route.where.b
        ? t("compare.order", { a: String(route.where.a), b: String(route.where.b) })
        : route.type === "figure" && route.where.name
          ? figureTitle(route.where, axes)
          : t(`object.${route.type}`))
    : "";
  const looking: LookingAt = {};
  if (route) {
    const where = { ...route.where };
    if (pair?.detail) {
      where.trial = pair.trial;
      where.against = pair.against;
      if (pair.seed != null) where.seed = pair.seed;
      where.category = pair.category;
      where.image = pair.detail.after.sha;
    }
    if (figure && typeof figure.trial === "number" && !where.proposal) where.trial = figure.trial;
    if (figure?.name === "plan_samples" && typeof figure.plan === "number")
      where.plan = figure.plan;
    if (figure?.name === "trial_thresholds" && typeof figure.cutoff === "number")
      where.cutoff = figure.cutoff;
    const trial = Number(where.trial);
    if (Number.isSafeInteger(trial) && trial > 0) looking.trial = trial;
    if (typeof where.image === "string") looking.image = where.image;
    if (focus) looking.trial = focus.trial;
    const proposal =
      route.type === "proposal" && route.id ? (items[0] as Proposal | undefined) : undefined;
    const plan = route.type === "plan" && !where.all ? (items[0] as Plan | undefined) : undefined;
    looking.showing = {
      type: route.type,
      id: route.id ?? (plan ? String(plan.id) : undefined),
      where,
      title: proposal
        ? proposal.title.slice(0, 200)
        : plan
          ? t("versions.plan", { id: version(plan.id) })
          : figure?.name === "plan_samples" && typeof figure.plan === "number"
            ? t("sample.plan", { id: version(figure.plan) })
            : heading.slice(0, 200),
    };
  }
  return { found, items, pair, heading, looking };
}

type ObjectProps = { route: Objects; view: ReturnType<typeof useObjectView> };

export function ObjectHeading({ route: { type, where }, view: { heading, items } }: ObjectProps) {
  return (
    <>
      <b className="min-w-0 text-heading [overflow-wrap:anywhere]">{heading}</b>
      {type !== "trial_changes" &&
        type !== "trial_compare" &&
        type !== "figure" &&
        type !== "plan" &&
        !(type === "thought" && where.write) &&
        type !== "paper" &&
        type !== "agent_call" && (
          <>
            <span className="text-body font-normal text-muted-foreground">
              {t("objects.count", { count: items.length })}
            </span>
            <span className="text-body font-normal text-muted-foreground">
              {[heading !== t(`object.${type}`) ? t(`object.${type}`) : "", conditions(where)]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </>
        )}
    </>
  );
}

export function ObjectsScreen({ route, view }: ObjectProps) {
  const { type, experimentId, where } = route;
  const { found, items, pair } = view;
  const comparing = type === "trial_changes";
  // A new point has its own URL. Its predecessor is unmounted during the read.
  // Let the arrow keys continue on the new point without stealing focus from chat.
  const chartControl = useRef<{ key: string; name: string } | null>(null);
  const key = JSON.stringify([experimentId, type, where.proposal, where.write]);
  useLayoutEffect(() => {
    const saved = chartControl.current;
    if (!saved || readState(found) === "loading") return;
    chartControl.current = null;
    if (saved.key === key && document.activeElement === document.body) {
      document
        .querySelector<HTMLElement>(`main [data-curve-control="${saved.name}"]`)
        ?.focus({ preventScroll: true });
    }
  });
  const keepFocus = (el: EventTarget) => {
    if (el instanceof HTMLElement && el.dataset.curveControl && document.activeElement === el)
      chartControl.current = { key, name: el.dataset.curveControl };
  };
  return (
    <main className="px-3 py-3 sm:px-5" onChangeCapture={(e) => keepFocus(e.target)}>
      {found.error ? (
        <p className="m-0 text-failed">{errorText(found.error)}</p>
      ) : comparing ? (
        <ImageChanges experimentId={experimentId} data={pair} />
      ) : readState(found) === "loading" ? (
        <p className="m-0 text-muted-foreground">…</p>
      ) : type === "paper" ? (
        <PaperPanel
          items={items as Paper[]}
          where={route.id ? { ...where, paper_id: route.id } : where}
          open={(w) => openPapers(experimentId, w)}
        />
      ) : items.length === 0 ? (
        <p className="m-0 text-muted-foreground">{t("objects.none")}</p>
      ) : (
        <Items
          experimentId={experimentId}
          type={type}
          items={items}
          history={where.all === "true" || where.all === true}
          proposal={typeof where.before_proposal === "string" ? where.before_proposal : undefined}
        />
      )}
    </main>
  );
}
