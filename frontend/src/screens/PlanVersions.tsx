import { usePlanHistory } from "@/lib/planVersions";
// Plans can be opened from a historical ground. Keep the referenced write in
// focus, and compare it only with the preceding write in that experiment.
import { ArrowRight, FileText } from "lucide-react";
import type { Experiment, ObjectSet, Plan, Proposal } from "@/api/types";
import { t, when } from "@/i18n";
import { actorName } from "@/lib/actors";
import { revisionText } from "@/lib/experimentHistory";
import { errorText } from "@/lib/errorText";
import { planRows, proposedPlanRows, priorPlan, runScale, type PlanRow } from "@/lib/planVersions";
import { go } from "@/lib/route";
import { planValueText } from "@/lib/talk";
import { useApi } from "@/lib/useApi";
import { toLineOfBox } from "@/lib/viewState";
import { Button } from "@/components/ui/button";
import { PlanSummary } from "./PlanSummary";
import { ReadingSection } from "./ReadingSection";
import { PlanExamples } from "./PlanOverview";
import { ProposalGrounds } from "./ProposalGrounds";

const note = "text-xs text-muted-foreground";

function Value({
  field,
  value,
  experimentId,
}: {
  field: PlanRow["field"];
  value: unknown;
  experimentId?: string;
}) {
  if (value === undefined) return <span className={note}>{t("plan.status.open")}</span>;
  if (field === "policy" && value) {
    const policy = value as NonNullable<Plan["content"]["policy"]>;
    return (
      <div className="flex flex-col gap-1 [overflow-wrap:anywhere]">
        <span>{planValueText(field, value)}</span>
        {policy.why && (
          <details>
            <summary className="cursor-pointer text-xs text-action">
              {t("versions.rationale")}
            </summary>
            {policy.why}
          </details>
        )}
      </div>
    );
  }
  if (field === "samples" && Array.isArray(value) && value.length)
    return (
      <div className="flex flex-wrap gap-2">
        {value.map(({ image, note }) => (
          <div key={image} className="flex max-w-48 flex-col gap-1 text-xs">
            {experimentId && (
              <img
                loading="lazy"
                className="h-24 w-32 rounded bg-backdrop object-contain"
                src={`/v1/experiments/${experimentId}/images/${image}?width=280`}
                alt={image.slice(0, 8)}
              />
            )}
            <span className="font-mono">{image.slice(0, 8)}…</span>
            {note}
          </div>
        ))}
      </div>
    );
  return (
    <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">
      {planValueText(field, value)}
    </span>
  );
}

function RunBar({ row, after }: { row: PlanRow; after?: boolean }) {
  const scale = runScale(row);
  if (!scale) return null;
  const value = after ? scale.b : scale.a;
  const fill = after ? "bg-action" : "bg-muted-foreground";
  return scale.slots ? (
    <div className="flex h-2 w-full gap-0.5" aria-hidden>
      {Array.from({ length: scale.total }, (_, index) => (
        <span
          key={index}
          className={`flex-1 rounded-sm ${index < value ? fill : "border border-dashed border-muted-foreground"}`}
        />
      ))}
    </div>
  ) : (
    <div aria-hidden className="h-2 rounded-sm bg-backdrop">
      <div
        className={`h-full rounded-sm ${fill}`}
        style={{ width: `${(value * 100) / scale.total}%` }}
      />
    </div>
  );
}

function Delta({
  rows,
  experimentId,
  before,
  after,
}: {
  rows: PlanRow[];
  experimentId?: string;
  before: string;
  after: string;
}) {
  return (
    <div data-plan-changes="" className="flex flex-col gap-2">
      {rows.map((row) => (
        <div
          key={row.field}
          className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-stretch gap-2 @min-[38rem]:grid-cols-[8rem_minmax(0,1fr)_auto_minmax(0,1fr)]"
        >
          <b className="col-span-full self-center @min-[38rem]:col-span-1">
            {t(`plan.item.${row.field}`)}
          </b>
          <div className="flex flex-col gap-1 rounded border border-line bg-sheet p-2">
            <small className={note}>{before}</small>
            <Value field={row.field} value={row.before} experimentId={experimentId} />
            <RunBar row={row} />
          </div>
          <ArrowRight className="size-4 self-center text-muted-foreground" aria-hidden />
          <div className="flex flex-col gap-1 rounded border border-action/30 bg-selected p-2">
            <small className={note}>{after}</small>
            <Value field={row.field} value={row.after} experimentId={experimentId} />
            <RunBar row={row} after />
          </div>
        </div>
      ))}
    </div>
  );
}

function Fields({ rows, experimentId }: { rows: PlanRow[]; experimentId?: string }) {
  return (
    <dl className="m-0 grid min-w-0 grid-cols-1 gap-x-2 gap-y-1 @min-[29rem]:grid-cols-[10rem_minmax(0,1fr)]">
      {rows.map((row) => (
        <div
          className="col-span-full grid grid-cols-subgrid gap-y-1 border-b border-line py-1.5 last:border-0"
          key={row.field}
        >
          <dt className="text-muted-foreground">{t(`plan.item.${row.field}`)}</dt>
          <dd className="m-0 min-w-0">
            <Value field={row.field} value={row.after} experimentId={experimentId} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RevisionList({ plans, experimentId }: { plans: Plan[]; experimentId: string }) {
  const { version } = usePlanHistory();
  const ordered = [...plans].sort((a, b) => a.id - b.id);
  return (
    <section data-plan-history="" className="min-w-0 rounded-lg border border-line bg-sheet">
      <h2 className="m-0 px-4 py-3 text-heading">{t("versions.history")}</h2>
      {ordered.map((plan, index) => {
        const changes = planRows(plan, ordered[index - 1]).filter((r) => r.changed);
        return (
          <button
            key={plan.id}
            type="button"
            data-open-version={plan.id}
            className="flex w-full cursor-pointer items-center gap-3 border-t border-line px-4 py-3 text-left text-body hover:bg-hover"
            onClick={() =>
              go(
                {
                  screen: "objects",
                  experimentId,
                  type: "plan",
                  id: String(plan.id),
                  where: {},
                  title: t("versions.plan", { id: version(plan.id) }),
                },
                "visit",
              )
            }
          >
            <span className="flex shrink-0 flex-col gap-1 tabular-nums">
              <b className="text-action">#{version(plan.id)}</b>
              <span className={note}>{when(plan.written_at)}</span>
            </span>
            <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              {index ? revisionText(plan, changes) : plan.content.goal}
            </span>
            <ArrowRight aria-hidden className="size-4 shrink-0 text-action" />
          </button>
        );
      })}
    </section>
  );
}

export function PlanVersions({
  plans,
  experimentId,
  history = false,
}: {
  plans: Plan[];
  experimentId?: string;
  history?: boolean;
}) {
  const { version } = usePlanHistory();
  // In a recorded call no unstated versions, images or latest plan are read.
  const read = useApi<ObjectSet<Plan>>(
    experimentId && !history && plans.length === 1
      ? `/v1/experiments/${experimentId}/objects/plan?all=true`
      : null,
  );
  const experiment = useApi<Experiment>(experimentId ? `/v1/experiments/${experimentId}` : null);
  const all = read.previous ? plans : (read.data?.items ?? plans);
  const current = plans[0];
  if (!current) return null;
  if (experimentId && (history || plans.length > 1))
    return <RevisionList plans={plans} experimentId={experimentId} />;
  const previous = priorPlan(all, current.id);
  const fields = planRows(current, previous);
  const changes = fields.filter((r) => r.changed);
  const same = fields.filter((r) => !r.changed);
  return (
    <section
      data-plan={current.id}
      className="@container flex min-w-0 flex-col gap-3 rounded border border-line bg-surface p-3 text-small"
    >
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <FileText aria-hidden className="size-4" />
        <b className="text-body">
          {experimentId ? t("plan.snapshot") : t("versions.plan", { id: version(current.id) })}
        </b>
        <span className={note}>
          {actorName(current.written_by)} · {when(current.written_at)}
        </span>
        {experimentId && (
          <nav
            className="ml-auto flex max-w-full flex-wrap items-center gap-1"
            aria-label={t("versions.history")}
          >
            <Button
              className="pointer-coarse:min-h-[44px]"
              variant="link"
              size="small"
              onClick={() =>
                go(
                  {
                    screen: "objects",
                    experimentId,
                    type: "plan",
                    id: null,
                    where: { all: true },
                    title: t("versions.history"),
                  },
                  "visit",
                )
              }
            >
              {t("versions.history")}
            </Button>
            {all.length > 1 &&
              [...all].reverse().map((p) => (
                <Button
                  key={p.id}
                  size="small"
                  className="pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"
                  variant={current.id === p.id ? "primary" : "default"}
                  aria-current={current.id === p.id ? "page" : undefined}
                  title={when(p.written_at)}
                  onClick={() =>
                    go({
                      screen: "objects",
                      experimentId,
                      type: "plan",
                      id: String(p.id),
                      where: {},
                      title: t("versions.plan", { id: version(p.id) }),
                    })
                  }
                >
                  #{version(p.id)}
                </Button>
              ))}
          </nav>
        )}
      </header>
      {experimentId && (
        <>
          <PlanSummary
            values={current.content}
            metric={experiment.previous ? undefined : experiment.data?.scoring.values?.metric}
          />
          <PlanExamples experimentId={experimentId} planId={current.id} />
        </>
      )}
      {read.error && <span className="text-failed">{errorText(read.error)}</span>}
      {previous &&
        (changes.length ? (
          <ReadingSection title={t("plan.previous", { id: version(previous.id) })}>
            <Delta
              rows={changes}
              experimentId={experimentId}
              before={t("versions.plan", { id: version(previous.id) })}
              after={t("versions.plan", { id: version(current.id) })}
            />
          </ReadingSection>
        ) : (
          <span className={note}>{t("versions.same")}</span>
        ))}
      {experimentId ? (
        <ReadingSection title={t("plan.savedValues")}>
          <Fields
            rows={fields.filter((row) => row.field !== "goal" && row.field !== "samples")}
            experimentId={experimentId}
          />
        </ReadingSection>
      ) : (
        <Fields rows={same} />
      )}
    </section>
  );
}

export function PlanProposal({ box, experimentId }: { box: Proposal; experimentId: string }) {
  const { version } = usePlanHistory();
  const id = box.preview?.plan_id;
  return (
    <section className="@container flex min-w-0 flex-col gap-3 rounded border border-line bg-surface p-3 text-small">
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-draft px-2 py-1 text-xs">
          {t(`work.box.state.${box.state}`)}
        </span>
        <b>{box.title}</b>
        <Button size="small" className="ml-auto" variant="link" onClick={() => toLineOfBox(box)}>
          {t("summary.decide")}
        </Button>
      </div>
      <Delta
        rows={proposedPlanRows(box)}
        experimentId={experimentId}
        before={
          typeof id === "number" ? t("versions.plan", { id: version(id) }) : t("versions.before")
        }
        after={t("versions.preview")}
      />
      <details>
        <summary className="cursor-pointer text-action">{t("versions.why")}</summary>
        <p>{box.reason}</p>
        <ProposalGrounds box={box} />
      </details>
    </section>
  );
}
