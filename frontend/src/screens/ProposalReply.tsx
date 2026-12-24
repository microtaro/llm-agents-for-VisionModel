// A worker's proposal answered in its line of the talk (annotation's screens/ProposalReply.tsx):
// the proposal was made in the talk, so it is decided there. What it does (its preview), the
// worker's reason, then the numbered options. Once decided, a record in one line, its contents on
// asking.
import { useLayoutEffect, useState } from "react";
import type { AgentInfo, ExperimentNow, ObjectSet, Proposal } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t, when } from "@/i18n";
import { workersAnswering } from "@/lib/decisions";
import { errorText } from "@/lib/errorText";
import { experimentStopping, reasonsText } from "@/lib/now";
import { JobsButton } from "./WorkJobs";
import { availableRuns, fitsBudget, runSeeds } from "@/lib/propose";
import { afterOf, withdrawnWhy } from "@/lib/talk";
import { useApi } from "@/lib/useApi";
import { changedText } from "@/lib/work";
import { useDeclineDraft, useProposalDraft } from "@/lib/viewState";
import { ProposalGrounds, ProposalViews } from "./ProposalGrounds";
import { TrialBar } from "./TrialBar";

export function ProposalReply({
  box,
  number,
  busy,
  onReady,
}: {
  box: Proposal;
  number?: number;
  busy?: boolean;
  onReady?: (id: string, ready: boolean, runs: number) => void;
}) {
  const experimentId = box.experiment_id;
  const agents = useApi<{ agents: AgentInfo[] }>(
    experimentId ? `/v1/experiments/${experimentId}/agents` : null,
  );
  const [opened, setOpened] = useState(false);
  const [declineReason, setDeclineReason] = useDeclineDraft(box.id);
  // An experiment made: its name as the worker wrote it, changed here before deciding.
  const making = box.tool === "experiment_create" && box.waiting;
  const [value, setValue] = useProposalDraft(box.id);
  const name = value ?? (typeof box.args.name === "string" ? box.args.name : "");
  const proposedSeeds = runSeeds(box);
  const runs = value === null ? (proposedSeeds?.length ?? 1) : Number(value);
  // While a worker answers, its answer may write the plan: the plan is not decided meanwhile.
  const writing = box.tool === "plan_set" && workersAnswering(agents.data?.agents ?? []);
  // The trial it started, while it goes: its bar in this line too (annotation's ProposalReply
  // draws the run it started as its RunBar). The experiment now is shared with the progress dialog.
  const started = box.tool === "trial_run" && box.state === "applied" ? box.outcome?.number : null;
  const waitingTrial = box.tool === "trial_run" && box.waiting;
  const now = useApi<ObjectSet<ExperimentNow>>(
    experimentId && (typeof started === "number" || waitingTrial)
      ? `/v1/experiments/${experimentId}/objects/experiment_now`
      : null,
  );
  // Starting the first trial is itself the decision to begin. A later stop
  // keeps the change reviewable until the separate decision to resume.
  const progress = now.previous ? undefined : now.data?.items[0];
  const status = progress?.status;
  const blocking = status?.reasons.filter((r) => r.code !== "not_started") ?? [];
  const paused = waitingTrial && (!status || blocking.length > 0);
  const going = progress?.trials.find((trial) => trial.number === started);
  const goingRuns = progress?.runs.filter((run) => run.trial === started) ?? [];

  const requested = !waitingTrial
    ? 0
    : proposedSeeds
      ? runs
      : Array.isArray(box.args.seeds)
        ? box.args.seeds.length
        : 1;
  const options = status ? availableRuns(status.budget) : [];
  const over = waitingTrial && status && !fitsBudget(status.budget, requested);
  const ready =
    box.waiting &&
    !box.execution_blocked &&
    !over &&
    !writing &&
    !paused &&
    (!making || Boolean(name.trim()));
  useLayoutEffect(() => {
    onReady?.(box.id, ready, requested);
  }, [box.id, onReady, ready, requested]);

  const details = afterOf(box);
  const trial = box.tool === "trial_run";
  const scope = trial ? box.preview?.scope : undefined;
  const body = (
    <div className="flex flex-col gap-1.5">
      {scope &&
        (scope.consult ||
          scope.declined ||
          scope.outside.length > 0 ||
          scope.reason === "unspecified") && (
          <div
            data-consult=""
            className="flex flex-col gap-1 border-l-2 border-processing bg-sheet px-2 py-1 text-small [overflow-wrap:anywhere]"
          >
            {scope.outside.length > 0 && (
              <b className="text-xs text-processing-ink">
                {t("reply.outside", {
                  items: scope.outside.map((k) => t(`plan.changeable.${k}`)).join(t("text.list")),
                })}
              </b>
            )}
            {scope.reason === "unspecified" && (
              <b className="text-xs text-processing-ink">{t("reply.unspecified")}</b>
            )}
            {scope.declined && (
              <>
                <b className="text-xs text-processing-ink">{t("reply.revisit")}</b>
                {scope.declined.reason && <span>{scope.declined.reason}</span>}
              </>
            )}
            {scope.consult && <span>{scope.consult}</span>}
          </div>
        )}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {details
          .filter(
            ([key]) =>
              !trial ||
              !["band.after.aim", "band.after.seeds", "band.after.startsRow"].includes(key),
          )
          .map(([key, values], index) => (
            <li key={`${key}-${index}`} className="break-words">
              {t(key, values)}
            </li>
          ))}
      </ul>
      <ProposalViews box={box} />
      {trial || box.reason || box.grounds?.length || box.expectation ? (
        <details>
          <summary className="cursor-pointer text-small text-action">{t("path.pending")}</summary>
          {trial &&
            details
              .filter(([key]) =>
                ["band.after.aim", "band.after.seeds", "band.after.startsRow"].includes(key),
              )
              .map(([key, values], i) => (
                <p key={i} className="my-1 break-words text-small">
                  {t(key, values)}
                </p>
              ))}
          {box.reason && <p className="my-1 text-small">{box.reason}</p>}
          <ProposalGrounds box={box} />
        </details>
      ) : null}
    </div>
  );

  // Decided, declined, withdrawn or failed: a record in one line, as the server's lines are, its
  // contents on asking.
  if (!box.waiting || !onReady) {
    const changed = changedText(box.changed);
    return (
      <section
        data-box={box.id}
        aria-label={t("reply.record")}
        className="flex flex-col gap-1 border-l-2 border-line pl-2 text-xs text-muted-foreground"
      >
        <span className="flex flex-wrap items-baseline gap-x-2">
          <b className="text-ink">{t(`work.box.state.${box.state}`)}</b>
          <span className="text-ink">
            {number && `${number}. `}
            {box.title}
          </span>
          {changed && <span>{t("work.decision.changedBy", { changes: changed })}</span>}
          {box.state === "withdrawn" && (
            <span>{t("band.withdrawn.why", { why: t(...withdrawnWhy(box.outcome)) })}</span>
          )}
          <Button variant="link" size="small" onClick={() => setOpened(!opened)}>
            {t(
              opened
                ? "reply.contents.close"
                : box.decided
                  ? "reply.contents"
                  : "reply.contents.made",
            )}
          </Button>
          <span className="text-note">{when(box.decided_at ?? box.created_at)}</span>
        </span>
        {box.state === "declined" && typeof box.outcome?.text === "string" && (
          <span className="text-ink [overflow-wrap:anywhere]">
            {t("reply.declineText", { text: box.outcome.text })}
          </span>
        )}
        {experimentId && going && progress && (
          <div className="text-body text-ink">
            <TrialBar
              trial={going}
              runs={goingRuns}
              experimentId={experimentStopping(progress) ? undefined : experimentId}
            />
          </div>
        )}
        {opened && (
          <div className="flex flex-col gap-1 border-t border-line pt-1 text-body text-ink">
            <span className="text-note text-muted-foreground">
              {t(box.decided ? "reply.contents.when" : "reply.contents.when.made")}
            </span>
            {body}
          </div>
        )}
      </section>
    );
  }

  return (
    <section
      data-box={box.id}
      aria-label={t("reply.label")}
      className="flex flex-col gap-1.5 rounded-md border-2 border-action bg-surface px-2.5 py-2 text-body pointer-coarse:[&_:is(button,select,input,summary)]:min-h-[44px]"
    >
      <span className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
        <b className="text-ink">{t("reply.head")}</b>
        <span>{when(box.created_at)}</span>
      </span>
      <b className="text-lead text-balance">
        {number && `${number}. `}
        {box.title}
      </b>
      {body}
      {making && (
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{t("experiment.new.name")}</span>
          <input
            disabled={busy}
            value={name}
            onChange={(e) => setValue(e.target.value)}
            className="rounded-md border border-line bg-surface px-2 py-1"
          />
        </label>
      )}
      {proposedSeeds && (
        <label className="flex items-center gap-2 text-small">
          {t("reply.runs")}
          <select
            disabled={busy || !options.length}
            value={options.includes(runs) ? runs : ""}
            onChange={(e) => setValue(e.target.value)}
            className="rounded-md border border-line bg-surface px-2 py-0.5"
          >
            {!options.includes(runs) && (
              <option value="" disabled>
                {t("reply.chooseRuns")}
              </option>
            )}
            {options.map((n) => (
              <option key={n} value={n}>
                {t("reply.runsValue", { count: n })}
              </option>
            ))}
          </select>
          {runs !== proposedSeeds.length && (
            <span className="text-xs text-muted-foreground">
              {t("reply.runsChanged", { count: proposedSeeds.length })}
            </span>
          )}
        </label>
      )}
      {over && <span className="text-small text-failed">{t("reply.excess")}</span>}
      {box.execution_blocked && (
        <span className="text-small">{t("error.model_execution_unavailable")}</span>
      )}
      {!box.execution_blocked && paused && experimentId && (
        <div data-held-trial="" className="flex flex-wrap items-center gap-1 text-xs">
          {now.error ? (
            <span className="text-failed">{errorText(now.error)}</span>
          ) : blocking.length ? (
            <>
              <b className="text-processing-ink">{reasonsText(blocking)}</b>
              <JobsButton experimentId={experimentId} inChat />
              <span>{t("reply.pausedTrial")}</span>
            </>
          ) : (
            t("judged.loading")
          )}
        </div>
      )}
      {writing && <span className="text-xs">{t("decide.writing")}</span>}
      <input
        type="text"
        className="min-w-0 flex-1 rounded-md border border-line bg-surface px-2 py-1 text-small text-ink placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-action"
        aria-label={t("reply.declineLabel")}
        placeholder={t("reply.declineDraft")}
        maxLength={300}
        disabled={busy}
        value={declineReason ?? ""}
        onChange={(event) => setDeclineReason(event.target.value || null)}
      />
      {declineReason?.trim() && (
        <span className="text-xs text-muted-foreground">{t("reply.declineAdvice")}</span>
      )}
    </section>
  );
}
