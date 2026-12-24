import { Retry } from "@/components/Retry";
// The line of work as a table (annotation's screens/WorkJobs.tsx): instead of a kanban (the
// workers' states and a kanban look at different things and confuse when shown together), opened
// from the activity button. Every job of the experiment in order, who it is of, why
// it waits (what holds it), and the way to cancel it.
import { Activity } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { ExperimentNow, Job, JobList, ObjectSet } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t, when } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { decideNow, stopTrial } from "@/lib/propose";
import { experimentControl } from "@/lib/now";
import { queryClient, useApi } from "@/lib/useApi";
import { jobTitle, runOfJob, waitText } from "@/lib/work";
import { NowView } from "./NowView";
import type { AppSettings } from "./Settings";

/** Live controls only belong to the experiment whose progress was opened. */
function Progress({ experimentId }: { experimentId: string }) {
  const { data: settings } = useApi<AppSettings>("/v1/settings", "saved");
  const found = useApi<ObjectSet<ExperimentNow>>(
    `/v1/experiments/${experimentId}/objects/experiment_now`,
  );
  const [busy, setBusy] = useState(false);
  const now = found.previous ? undefined : found.data?.items[0];
  if (found.error)
    return (
      <p role="alert" className="text-failed">
        {errorText(found.error)} <Retry />
      </p>
    );
  if (!now) return <p role="status">{t("desk.loading")}</p>;
  const tool = experimentControl(now);
  const decide = () => {
    if (!tool) return;
    setBusy(true);
    decideNow(experimentId, {
      tool,
      args: { experiment_id: experimentId },
      title: t(`work.tool.${tool}`),
      reason: t("going.reason"),
    })
      .then(() => toast.success(t("band.decided")))
      .catch((reason) => toast.error(errorText(reason)))
      .finally(async () => {
        await queryClient.invalidateQueries();
        setBusy(false);
      });
  };
  return (
    <section data-progress-detail="" className="mb-4 border-b border-line pb-3">
      <NowView
        now={now}
        experimentId={experimentId}
        actions={
          tool && (
            <Button
              disabled={busy || (tool === "experiment_start" && !settings?.machine.model_execution)}
              onClick={decide}
              className="pointer-coarse:min-h-[44px]"
            >
              {t(tool === "experiment_start" ? "going.goOn" : "going.stop")}
            </Button>
          )
        }
      />
    </section>
  );
}

export function JobsButton({
  experimentId,
  inChat = false,
}: {
  experimentId: string | null;
  inChat?: boolean;
}) {
  const jobs = useApi<JobList>(experimentId ? `/v1/jobs?experiment=${experimentId}` : "/v1/jobs");
  const [open, setOpen] = useState(false);
  const list = jobs.previous ? null : jobs.data;
  const progress = useApi<ObjectSet<ExperimentNow>>(
    experimentId && !inChat ? `/v1/experiments/${experimentId}/objects/experiment_now` : null,
  );
  const now = !progress.previous && progress.data?.items[0];
  const stopped = now && experimentControl(now) === "experiment_start";
  const label = t(experimentId ? "work.progress" : "work.jobs.title");
  const active = list?.jobs.filter((job) => job.active) ?? [];
  const runs = active.filter((job) => job.kind === "run");
  const summary = [
    stopped ? t("summary.stopped") : "",
    runs.length
      ? t("work.jobs.runs", {
          running: runs.filter((j) => j.state === "running").length,
          queued: runs.filter((j) => j.state === "queued").length,
        })
      : "",
    active.length > runs.length ? t("work.jobs.replies", { n: active.length - runs.length }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
  // Read again while anything goes or waits, until it ends, by the one watch of the line of work
  // (lib/workWatch).
  const act = (doing: Promise<unknown>, done: string) =>
    void doing
      .then(() => toast.success(done))
      .catch((reason) => toast.error(errorText(reason)))
      .finally(() => void queryClient.invalidateQueries());
  return (
    <>
      <Button
        data-progress={experimentId ?? undefined}
        variant={inChat ? "link" : "default"}
        className={
          inChat
            ? "text-small"
            : "pointer-coarse:min-h-[44px] @max-[25rem]/header:size-8 @max-[25rem]/header:p-0"
        }
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={[label, summary].filter(Boolean).join(" · ")}
      >
        <Activity className={active.length ? "size-4 text-processing-ink" : "size-4"} aria-hidden />
        <span className={inChat ? undefined : "@max-[25rem]/header:sr-only"}>
          {inChat ? t("reply.seeStatus") : [label, summary].filter(Boolean).join(" · ")}
        </span>
      </Button>
      <WorkJobs
        open={open}
        onOpenChange={setOpen}
        list={list}
        experimentId={experimentId}
        error={jobs.error ? errorText(jobs.error) : undefined}
        onStop={(experimentId, trial) =>
          act(
            stopTrial(experimentId, trial, t("trial.stop", { trial }), t("going.reason")),
            t("trial.stopped", { trial }),
          )
        }
        onCancel={(job) =>
          act(api(`/v1/jobs/${job.id}/cancel`, { body: {} }), t("work.job.cancelled"))
        }
      />
    </>
  );
}

export function WorkJobs({
  open,
  onOpenChange,
  list,
  experimentId,
  error,
  onStop,
  onCancel,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  list: JobList | null;
  experimentId?: string | null;
  error?: string;
  /** A run is stopped with its trial, the person's decision (trial_stop: the runs one decision
   * started stop together). */
  onStop: (experimentId: string, trial: number) => void;
  onCancel: (job: Job) => void;
}) {
  const jobs = list?.jobs ?? [];
  const active = jobs.filter((job) => job.active);
  const past = jobs.filter((job) => !job.active);
  const table = (rows: Job[]) => (
    <table className="w-full border-collapse text-sm">
      <thead>
        <tr className="border-b border-line text-left text-xs text-muted-foreground">
          <th className="py-1 pr-2 font-normal">{t("work.jobs.agent")}</th>
          <th className="py-1 pr-2 font-normal">{t("work.jobs.what")}</th>
          <th className="py-1 pr-2 font-normal">{t("work.jobs.state")}</th>
          <th className="py-1 pr-2 font-normal">{t("work.jobs.when")}</th>
          <th className="py-1 font-normal" />
        </tr>
      </thead>
      <tbody>
        {rows.map((job) => {
          const live = job.active;
          const run = runOfJob(job);
          const place = job.experiment_id;
          return (
            <tr key={job.id} className="border-b border-line align-top">
              <td className="whitespace-nowrap py-1 pr-2">
                {job.agent ? t(`agent.${job.agent}`) : ""}
              </td>
              <td className="py-1 pr-2">
                <span className="line-clamp-2">{jobTitle(job)}</span>
                {job.error && <span className="block text-xs text-failed">{job.error}</span>}
              </td>
              <td className="whitespace-nowrap py-1 pr-2">
                {t(`work.job.state.${job.state}`)}
                {/* What an answer ended in: a question waits for the person. */}
                {job.said && (
                  <span className="block text-xs text-muted-foreground">
                    {t(`work.job.said.${job.said}`)}
                  </span>
                )}
                {job.state === "queued" && (
                  <span className="block text-xs text-muted-foreground">
                    {t("work.job.position", { position: job.position ?? "" })} {waitText(job)}
                  </span>
                )}
              </td>
              <td className="whitespace-nowrap py-1 pr-2 text-xs text-muted-foreground">
                {when(job.ended_at ?? job.started_at ?? job.created_at)}
              </td>
              <td className="py-1 text-right">
                {live &&
                  (run && place ? (
                    experimentId ? null : (
                      <Button size="small" variant="link" onClick={() => onStop(place, run.trial)}>
                        {t("trial.stop", { trial: run.trial })}
                      </Button>
                    )
                  ) : (
                    <Button size="small" variant="link" onClick={() => onCancel(job)}>
                      {t("work.job.cancel")}
                    </Button>
                  ))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t(experimentId ? "work.progress" : "work.jobs.title")}
      wide
    >
      <div className="px-5 py-3">
        {experimentId && <Progress experimentId={experimentId} />}
        {error ? (
          <p role="alert" className="text-failed">
            {error} <Retry />
          </p>
        ) : !list ? (
          <p role="status">{t("desk.loading")}</p>
        ) : jobs.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">{t("work.jobs.none")}</p>
        ) : !experimentId ? (
          table(jobs)
        ) : (
          <>
            {active.length > 0 && table(active)}
            {past.length > 0 && (
              <details className="mt-1" data-past-jobs="">
                <summary className="cursor-pointer text-body text-action pointer-coarse:min-h-[44px] pointer-coarse:pt-3">
                  {t("work.jobs.history", { count: past.length })}
                </summary>
                {table(past)}
              </details>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
