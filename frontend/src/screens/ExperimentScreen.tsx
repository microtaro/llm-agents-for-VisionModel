import { Retry } from "@/components/Retry";
// One conversation and six views of its experiment. Deep links to individual
// records still work, with the same trial and a way back to the overview.
import { page, type Desk } from "@/lib/workspace";
import { ModelExample } from "./OutputComparison";
import { ModelExplanation } from "./ModelRead";
import { ExperimentOverview } from "./ExperimentOverview";
import { ReportView } from "./ReportView";
import { GalleryView } from "./GalleryView";
import { type ReactNode, useEffect, useState } from "react";
import { toast } from "sonner";
import { Rows } from "@/components/Rows";
import type {
  Adoption,
  Experiment,
  ExperimentNow,
  ObjectSet,
  PlanState,
  SnapshotCard,
  Trial,
  TrialPath,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { ExperimentHistory } from "./ExperimentHistory";
import { api } from "@/api/client";
import { errorText } from "@/lib/errorText";
import { adoptionStart } from "@/lib/decisions";
import { decideNow } from "@/lib/propose";
import { go, type Tab } from "@/lib/route";
import { PlanOverview } from "./PlanOverview";
import { scoringRows } from "@/lib/scoring";
import { queryClient, useApi } from "@/lib/useApi";
import { BasicFigures, FigureView, ShownFigures } from "./FigureView";
import { DataFactsView, MeasureView, TrialTable } from "./ResultViews";
import { Conditions } from "./TrialCards";
import type { Preview } from "./ImageChanges";
import { experimentControl } from "@/lib/now";
import { metricName, TrialComparison } from "./TrialComparison";
import { TrialPathView } from "./TrialPathView";
import { ResultCharts } from "./ResultCharts";
import { PaperReferences } from "./Papers";

// Opening an unstarted experiment initiates the plan conversation even if
// the person never opens the progress dialog.
function useBeginPlan(experimentId: string) {
  const found = useApi<ObjectSet<ExperimentNow>>(
    `/v1/experiments/${experimentId}/objects/experiment_now`,
  );
  const now = found.previous ? undefined : found.data?.items[0];
  const notStarted =
    now?.status.reasons.length === 1 && now.status.reasons[0].code === "not_started";
  // Opening an experiment that has not started begins its plan stage (annotation's
  // start_interview): the server wakes the steward once, when nothing moves or waits.
  useEffect(() => {
    if (!notStarted) return;
    api(`/v1/experiments/${experimentId}/plan/begin`, { body: {} })
      .then(() => void queryClient.invalidateQueries())
      .catch((reason) => toast.error(errorText(reason)));
  }, [experimentId, notStarted]);
  return { startError: found.error, now };
}

/** The goal and the measure: the plan now, how runs are scored and the measure's state. */
function Purpose({ experimentId }: { experimentId: string }) {
  const base = `/v1/experiments/${experimentId}`;
  const plan = useApi<PlanState>(`${base}/plan/state`);
  const experiment = useApi<Experiment>(base);
  if (plan.error)
    return (
      <p role="alert" className="m-0 text-failed">
        {errorText(plan.error)} <Retry />
      </p>
    );
  if (!plan.data || plan.previous) return <p role="status">{t("desk.loading")}</p>;
  const scoring = !experiment.previous ? experiment.data?.scoring : undefined;
  return (
    <PlanOverview experimentId={experimentId} plan={plan.data} scoring={scoring}>
      {scoring && <PlanScoring experimentId={experimentId} scoring={scoring} />}
      <BasicFigures experimentId={experimentId} axis="purpose" />
    </PlanOverview>
  );
}

function PlanScoring({
  experimentId,
  scoring,
}: {
  experimentId: string;
  scoring: Experiment["scoring"];
}) {
  const base = `/v1/experiments/${experimentId}`;
  const snap = useApi<ObjectSet<SnapshotCard>>(`${base}/objects/snapshot`);
  const measure = useApi<ObjectSet<Record<string, unknown>>>(`${base}/objects/scoring_state`);
  return (
    <>
      {snap.error && (
        <p className="m-0 text-failed">
          {errorText(snap.error)} <Retry />
        </p>
      )}
      {measure.error && (
        <p className="m-0 text-failed">
          {errorText(measure.error)} <Retry />
        </p>
      )}
      <Rows rows={scoringRows(scoring, snap.previous ? undefined : snap.data?.items[0])} />
      <p className="m-0 text-xs text-muted-foreground">{t("scoring.fixed")}</p>
      {!measure.previous && measure.data?.items[0] && (
        <MeasureView measure={measure.data.items[0]} />
      )}
    </>
  );
}

function ModelTab({ desk }: { desk: Desk }) {
  const {
    trial,
    path: chosen,
    route: { experimentId },
  } = desk;
  const [figuresOpen, openFigures] = useState(false);
  const experiment = useApi<Experiment>(`/v1/experiments/${experimentId}`);
  const task = experiment.data?.scoring.values.task;
  const structure = useApi<ObjectSet<Record<string, unknown>>>(
    chosen
      ? `/v1/experiments/${experimentId}/objects/figure?name=trial_structure&trial=${trial}`
      : null,
  );
  const graph = structure.previous ? null : structure.data?.items[0];
  const view = (name: string, number?: number) =>
    go({
      screen: "objects",
      experimentId,
      type: "figure",
      id: null,
      title: "",
      where: { name, ...(number ? { trial: number } : {}) },
    });
  return (
    <section className="flex min-w-0 flex-col gap-3" data-model="">
      {experiment.error && (
        <p className="text-failed">
          {errorText(experiment.error)} <Retry />
        </p>
      )}
      {chosen && <ModelExplanation desk={desk} />}
      {!chosen && !desk.paths.length && experiment.data?.plan.policy && (
        <div className="mb-2">
          <b>{t("library.activity.candidate")}</b>
          {experiment.data.plan.policy.candidates.map((name) => (
            <Button
              key={name}
              variant="link"
              className="ml-3 min-h-11 whitespace-normal [overflow-wrap:anywhere]"
              onClick={() => go({ screen: "library", section: "shelf", item: name, task })}
            >
              {name}
            </Button>
          ))}
        </div>
      )}
      {structure.error && (
        <p role="alert" className="m-0 text-failed">
          {errorText(structure.error)} <Retry />
        </p>
      )}
      {chosen && !graph && !structure.error && <p role="status">{t("desk.loading")}</p>}
      {graph && (
        <FigureView
          key={trial}
          hideTitle
          experimentId={experimentId}
          figure={graph}
          modelExample={chosen?.measured ? <ModelExample desk={desk} /> : undefined}
        />
      )}
      {chosen && !!(graph?.missing || structure.error) && (
        <Button size="small" className="self-start" onClick={() => view("trial_program", trial)}>
          {t(chosen.card.base ? "figure.trial_program" : "path.programFirst")}
        </Button>
      )}
      {chosen?.before && <PaperReferences thought={chosen.before} experimentId={experimentId} />}
      <div className="flex flex-wrap gap-x-4 gap-y-1">
        {!!desk.paths.length && (
          <Button variant="link" onClick={() => view("trials_models")}>
            {t("model.records")}
          </Button>
        )}
        <details className="open:basis-full" onToggle={(e) => openFigures(e.currentTarget.open)}>
          <summary className="cursor-pointer text-small text-action">
            {t("figure.shownTitle")}
          </summary>
          {figuresOpen && <ShownFigures experimentId={experimentId} axis="model" />}
        </details>
        <Button variant="link" onClick={() => go({ screen: "library", section: "shelf", task })}>
          {t("model.library")}
        </Button>
      </div>
    </section>
  );
}

/** The results: every trial with its runs and its mean and spread on the measure. */
/** Adopting a trial (definition 4): test is scored once, so it is asked once in a window before it
 * is done; once adopted, the trial and its test score. A decision about the results, so here. */
function Adopt({ experimentId, paths }: { experimentId: string; paths: TrialPath[] }) {
  const found = useApi<ObjectSet<Adoption>>(
    `/v1/experiments/${experimentId}/objects/experiment_adoption`,
  );
  const scored = paths
    .filter((p) => p.card.scored && p.card.mean != null)
    .sort((a, b) => b.trial - a.trial);
  const best = scored.find((p) => p.card.best)?.trial ?? null;
  const [chosen, setChosen] = useState<number | null>(null);
  const [asking, setAsking] = useState(false);
  if (found.error)
    return (
      <p role="alert">
        {errorText(found.error)} <Retry />
      </p>
    );
  if (found.previous || !found.data) return null;
  const adopted = found.data.items[0];
  if (adopted)
    return (
      <p className="m-0">
        {t("adopt.done", {
          trial: adopted.trial,
          run: adopted.run,
          scores: Object.entries(adopted.test.task)
            .map(([metric, value]) => `${metricName(metric)} ${value.toFixed(3)}`)
            .join(t("text.list")),
        })}
      </p>
    );
  if (!scored.length) return null;
  const trial =
    chosen ??
    adoptionStart(
      scored.map((tr) => tr.trial),
      best,
    );
  const adopt = () => {
    setAsking(false);
    decideNow(experimentId, {
      tool: "trial_adopt",
      args: { experiment_id: experimentId, trial },
      title: t("decision.do.adopt", { trial }),
      reason: t("going.reason"),
    })
      .then(() => toast.success(t("band.decided")))
      .catch((reason) => toast.error(errorText(reason)))
      .finally(() => void queryClient.invalidateQueries());
  };
  return (
    <details>
      <summary className="cursor-pointer text-small text-action">{t("summary.adopt")}</summary>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2">
          {t("adopt.which")}
          <select
            value={trial}
            onChange={(e) => setChosen(Number(e.target.value))}
            className="rounded-md border border-line bg-surface px-2 py-1"
          >
            {scored.map((tr) => (
              <option key={tr.trial} value={tr.trial}>
                {t("trial.number", { number: tr.trial })} · {metricName(tr.metric)}{" "}
                {tr.card.mean?.toFixed(4)} {tr.card.best && t("path.top")}
              </option>
            ))}
          </select>
        </label>
        <Button size="small" onClick={() => setAsking(true)}>
          {t("adopt.do")}
        </Button>
        <Confirm
          open={asking}
          title={t("adopt.confirm.title", { trial })}
          message={t("adopt.confirm.body")}
          confirm={t("adopt.do")}
          cancel={t("reply.cancel")}
          onConfirm={adopt}
          onCancel={() => setAsking(false)}
        />
      </div>
    </details>
  );
}

interface TabProps {
  preview: Preview;
  experimentId: string;
  paths: TrialPath[] | null;
  trial?: number;
  pathError?: string;
}

function Results({ experimentId, paths, trial, pathError, preview }: TabProps) {
  const base = `/v1/experiments/${experimentId}/objects`;
  const trials = useApi<ObjectSet<Trial>>(`${base}/trial`);
  const measure = useApi<ObjectSet<Record<string, unknown>>>(`${base}/scoring_state`);
  if (trials.error)
    return (
      <p className="m-0 text-failed">
        {errorText(trials.error)} <Retry />
      </p>
    );
  if (!trials.data) return null;
  if (!trials.data.items.length)
    return <p className="m-0 text-muted-foreground">{t("trial.none")}</p>;
  const conditions = measure.data?.items[0]?.conditions as
    | { train_images: number; val_images: number; limit_seconds: number }
    | undefined;
  return (
    <section className="flex flex-col gap-3">
      <details className="order-last">
        <summary className="cursor-pointer text-small text-action">{t("summary.trials")}</summary>
        <TrialTable
          experimentId={experimentId}
          trials={trials.data.items}
          measure={measure.data?.items[0] ?? null}
        />
      </details>
      {pathError ? (
        <p className="m-0 text-failed">
          {pathError} <Retry />
        </p>
      ) : paths ? (
        <div className="flex min-w-0 flex-col gap-3">
          <TrialComparison
            experimentId={experimentId}
            paths={paths}
            trial={trial}
            conditions={<Conditions conditions={conditions} />}
          />
          {trial && !paths.some((p) => p.trial === trial) && (
            <p className="m-0 text-muted-foreground">{t("note.noTrial", { trial })}</p>
          )}
          {paths
            .filter((p) => p.trial === trial)
            .map((path) => (
              <TrialPathView
                key={path.trial}
                experimentId={experimentId}
                path={path}
                compareTo={
                  paths.find(
                    (p) => p.trial === path.card.base && p.measured?.steps && !p.measured.untrained,
                  )?.trial
                }
                preview={preview}
              />
            ))}
        </div>
      ) : (
        <p className="m-0 text-muted-foreground">{t("path.loading")}</p>
      )}
      {paths && trial && <ResultCharts experimentId={experimentId} paths={paths} trial={trial} />}
      {paths && <Adopt experimentId={experimentId} paths={paths} />}
    </section>
  );
}

/** The data: the snapshot the experiment learns from, its splits and classes. */
function Data({ experimentId }: { experimentId: string }) {
  const found = useApi<ObjectSet<SnapshotCard>>(`/v1/experiments/${experimentId}/objects/snapshot`);
  const facts = useApi<ObjectSet<Record<string, unknown>>>(
    `/v1/experiments/${experimentId}/objects/data_facts`,
  );
  const snap = found.data?.items[0];
  if (found.error)
    return (
      <p className="m-0 text-failed">
        {errorText(found.error)} <Retry />
      </p>
    );
  if (!snap) return null;
  if (snap.error) return <p className="m-0 text-failed">{snap.error}</p>;
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {facts.error && (
        <p className="m-0 text-failed">
          {errorText(facts.error)} <Retry />
        </p>
      )}
      {facts.data?.items[0] && !facts.previous ? (
        <DataFactsView
          data={facts.data.items[0]}
          title={[t("snapshot.title", { id: snap.id }), t(`snapshot.form.${snap.form}`)].join(
            " · ",
          )}
        />
      ) : (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 text-large">{t("snapshot.title", { id: snap.id })}</h2>
          <Rows
            rows={[
              [t("snapshot.form"), t(`snapshot.form.${snap.form}`)],
              ...Object.entries(snap.counts ?? {}).map(([split, count]): [string, ReactNode] => [
                t(`snapshot.split.${split}`),
                t("common.images", { count }),
              ]),
              [t("snapshot.classes"), (snap.classes ?? []).join(t("text.list"))],
            ]}
          />
        </section>
      )}
      <BasicFigures experimentId={experimentId} axis="data" />
    </div>
  );
}

const details: Partial<Record<Tab, (props: TabProps) => ReactNode>> = {
  data: Data,
  results: Results,
};

export function ExperimentScreen({
  experimentId,
  tab,
  paths,
  trial,
  pathError,
  preview,
  desk,
  ready,
  reportError,
}: TabProps & { tab: Tab; desk: Desk; ready: boolean; reportError?: string }) {
  const { startError, now } = useBeginPlan(experimentId);
  const View = details[tab];
  const props = {
    experimentId,
    trial,
    pathError,
    paths,
    preview,
  };
  const problem = pathError ?? reportError;
  return (
    <>
      {startError && (
        <p role="alert" className="m-0 px-5 py-3 text-failed">
          {errorText(startError)}
        </p>
      )}
      <main className="@container min-w-0 px-3 py-3 sm:px-5">
        {tab === "purpose" ? (
          <Purpose experimentId={experimentId} />
        ) : View ? (
          <View {...props} />
        ) : problem ? (
          <p role="alert" className="text-failed">
            {problem} <Retry />
          </p>
        ) : !ready ? (
          <p role="status">{t("desk.loading")}</p>
        ) : desk.missing ? (
          <div className="flex items-center gap-3">
            {t(
              desk.missing === "report"
                ? "desk.unknownReport"
                : desk.missing === "base" && desk.base
                  ? "missing.same_trial"
                  : "missing.no_trial",
            )}
            <Button onClick={() => go(page(experimentId, tab))}>{t("desk.latest")}</Button>
          </div>
        ) : tab === "history" ? (
          <ExperimentHistory desk={desk} />
        ) : tab === "report" ? (
          <ReportView key={desk.report?.number} desk={desk} />
        ) : tab === "gallery" ? (
          <GalleryView desk={desk} />
        ) : (
          <>
            {now &&
              (experimentControl(now) === "experiment_start" || now.turns.includes("ended")) && (
                <div className="mb-2">
                  <Adopt key={experimentId} experimentId={experimentId} paths={desk.paths} />
                </div>
              )}
            <ExperimentOverview
              desk={desk}
              input={<Data experimentId={experimentId} />}
              model={<ModelTab desk={desk} />}
            />
          </>
        )}
      </main>
    </>
  );
}
