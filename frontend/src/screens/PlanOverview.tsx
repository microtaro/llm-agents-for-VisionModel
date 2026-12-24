// What should the model output? Keep the examples above the settings.
// Text and questions belong to the conversation; the editable fields here are
// the same bounded corrections as the plan stage.
import {
  type Estimate,
  type ObjectSet,
  type Scoring,
  type PlanState,
  type ShelfModel,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { PlanSummary } from "./PlanSummary";
import { ReadingSection } from "./ReadingSection";
import { errorText } from "@/lib/errorText";
import { spanText } from "@/lib/estimate";
import { isEditable } from "@/lib/planEdit";
import { go } from "@/lib/route";
import { planValueText } from "@/lib/talk";
import { useApi } from "@/lib/useApi";
import { FigureView } from "./FigureView";
import { ModelChoice, PolicyValue } from "./ModelChoice";
import { PlanEdit } from "./PlanEdit";
import type { AppSettings } from "./Settings";
import { EstimateView } from "./ResultViews";

type Item = PlanState["items"][number];
const note = "text-xs text-muted-foreground";

function Status({ row }: { row?: Item }) {
  if (!row) return null;
  return (
    <span className={row.status === "open" ? "rounded-sm bg-draft px-1.5 text-xs" : note}>
      {t(`plan.status.${row.status}`)}
    </span>
  );
}

function Estimates({ experimentId }: { experimentId: string }) {
  const found = useApi<ObjectSet<Estimate>>(`/v1/experiments/${experimentId}/objects/estimate`);
  if (found.error) return <p className="m-0 text-failed">{errorText(found.error)}</p>;
  const estimate = found.data?.items[0];
  if (found.previous || !estimate) return null;
  return (
    <details>
      <summary className="cursor-pointer text-small text-action">
        {t("estimate.title")}
        {estimate.models.map((m) => (
          <span
            key={m.model}
            className="ml-3 inline-block max-w-full text-xs text-ink [overflow-wrap:anywhere]"
          >
            {m.model}{" "}
            <span className={m.state === "failed" ? "text-failed" : "text-muted-foreground"}>
              {m.state === "measured" && m.run_seconds != null
                ? spanText(m.run_seconds)
                : t(`overview.estimate.${m.state}`)}
            </span>
          </span>
        ))}
      </summary>
      <EstimateView estimate={estimate} />
    </details>
  );
}

function Models({
  experimentId,
  row,
  task,
  started,
}: {
  experimentId: string;
  row: Item;
  task?: string;
  started: boolean;
}) {
  const shelf = useApi<ObjectSet<ShelfModel>>(
    `/v1/experiments/${experimentId}/objects/shelf_model`,
  );
  return (
    <div className="flex min-w-0 flex-col gap-1 border-b border-line pb-2">
      <div className="flex flex-wrap items-center gap-x-2">
        <b>{t("plan.item.policy")}</b>
        <Status row={row} />
        {!shelf.previous && shelf.data && (
          <ModelChoice
            key={JSON.stringify(row.value)}
            experimentId={experimentId}
            models={shelf.data.items}
            item={row}
            started={started}
          />
        )}
      </div>
      {task && <PolicyValue models={shelf.data?.items ?? []} item={row} task={task} />}
      {shelf.error && <span className="text-failed">{errorText(shelf.error)}</span>}
    </div>
  );
}

const panel = "flex min-w-0 flex-col gap-2 rounded-md border border-line bg-surface p-3 text-small";
const pairs = "m-0 grid min-w-0 grid-cols-1 gap-x-6 gap-y-2 @min-[36rem]:grid-cols-2";

function Setting({ experimentId, row }: { experimentId: string; row?: Item }) {
  if (!row || !isEditable(row.item)) return null;
  const written = row.status !== "open";
  return (
    <div className={row.item === "scope" ? "col-span-full min-w-0" : "min-w-0"}>
      <dt className="flex flex-wrap items-center gap-x-2">
        <b>{t(`plan.item.${row.item}`)}</b>
        <Status row={row} />
        {written && <PlanEdit experimentId={experimentId} item={row.item} value={row.value} />}
      </dt>
      {written && (
        <dd className="m-0">
          {planValueText(row.item, row.value)}
          {row.item === "scope" &&
            !(row.value as { reporting?: string } | undefined)?.reporting && (
              <span> · {t("desk.cadence", { mode: t("desk.mode.auto") })}</span>
            )}
        </dd>
      )}
    </div>
  );
}

export function PlanOverview({
  experimentId,
  plan,
  scoring,
  children,
}: {
  experimentId: string;
  plan: PlanState;
  scoring?: Scoring;
  children: React.ReactNode;
}) {
  const row = (key: Item["item"]) => plan.items.find((v) => v.item === key);
  const goal = row("goal");
  const policy = row("policy");
  const { data: settings } = useApi<AppSettings>("/v1/settings", "saved");
  const excluded = row("leave_out");
  const task = scoring?.values.task;
  const values = Object.fromEntries(plan.items.map((item) => [item.item, item.value]));
  return (
    <section
      data-overview={plan.plan_id}
      className="@container flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]"
    >
      <header className={panel}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={note}>
            {t("plan.item.goal")} · <Status row={goal} />
          </span>
          {task && (
            <b title={t("plan.task.fixed")} className="rounded-sm bg-selected px-2 py-0.5">
              {t(`task.${task}`)}
            </b>
          )}
          {plan.started && <span className={note}>{t("plan.started")}</span>}
          <Button
            className="ml-auto pointer-coarse:min-h-[44px]"
            size="small"
            variant="link"
            onClick={() =>
              go({
                screen: "objects",
                experimentId,
                type: "plan",
                id: null,
                where: { all: true },
                title: t("versions.history"),
              })
            }
          >
            {t("versions.history")}
          </Button>
        </div>
        <PlanSummary experimentId={experimentId} values={values} metric={scoring?.values.metric} />
        {!plan.started && <span className={note}>{t("planEdit.goalHelp")}</span>}
        {!plan.started && (
          <p className="m-0 rounded bg-draft px-2 py-1">
            {plan.next ? t("plan.next", { item: t(`plan.item.${plan.next}`) }) : t("plan.ready")}
          </p>
        )}
      </header>
      <PlanExamples
        experimentId={experimentId}
        planId={plan.plan_id}
        samplesRow={row("samples")}
        excluded={excluded}
      />
      <ReadingSection title={t("plan.criteria")}>
        <dl className={pairs}>
          <Setting experimentId={experimentId} row={row("target")} />
          <Setting experimentId={experimentId} row={row("limits")} />
        </dl>
      </ReadingSection>
      <ReadingSection title={t("plan.conditions")}>
        {policy && (
          <Models experimentId={experimentId} row={policy} task={task} started={plan.started} />
        )}
        <dl className={pairs}>
          <Setting experimentId={experimentId} row={row("scope")} />
          <Setting experimentId={experimentId} row={row("budget")} />
          {settings?.machine.model_execution === false ? (
            <div>
              <dt>
                <b>{t("plan.item.machine")}</b>
              </dt>
              <dd className="m-0 text-small">{t("app.reviewDetail")}</dd>
            </div>
          ) : (
            <Setting experimentId={experimentId} row={row("machine")} />
          )}
        </dl>
        <Estimates experimentId={experimentId} />
      </ReadingSection>
      <ReadingSection title={t("plan.scoringDetails")} lazy>
        {children}
      </ReadingSection>
    </section>
  );
}

export function PlanExamples({
  experimentId,
  planId,
  samplesRow,
  excluded,
}: {
  experimentId: string;
  planId: number;
  samplesRow?: Item;
  excluded?: Item;
}) {
  // The values and sources come from the very same version as the images.
  const samples = useApi<ObjectSet<Record<string, unknown>>>(
    `/v1/experiments/${experimentId}/objects/figure?name=plan_samples&plan=${planId}`,
  );
  const figure = !samples.previous && samples.data?.items[0];
  return (
    <>
      {samples.error && <p className="m-0 text-failed">{errorText(samples.error)}</p>}
      {figure && (
        <FigureView
          experimentId={experimentId}
          figure={figure}
          extra={
            samplesRow && (
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                <Status row={samplesRow} />
                {excluded && (
                  <>
                    <b>{t("plan.item.leave_out")}</b>
                    <Status row={excluded} />
                    {!!figure.missing &&
                      excluded.status !== "open" &&
                      planValueText("leave_out", excluded.value)}
                  </>
                )}
              </span>
            )
          }
        />
      )}
    </>
  );
}
