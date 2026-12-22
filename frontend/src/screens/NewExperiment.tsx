import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { Experiment, Remarked, Scoring, ShelfModel, SnapshotCard } from "@/api/types";
import { Rows } from "@/components/Rows";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { datasetName } from "@/lib/datasets";
import { errorText } from "@/lib/errorText";
import {
  calledName,
  imageCount,
  type Task,
  TASK_OF_FORM,
  TASKS,
  taskShelf,
  taskSnapshots,
} from "@/lib/library";
import { remarkedLines, scoringRows } from "@/lib/scoring";
import { go } from "@/lib/route";
import { queryClient, usePosted } from "@/lib/useApi";
import { page } from "@/lib/workspace";
import { LibraryImages } from "./LibraryImages";

/** Distinguish versions of the same dataset without leading with a digest. */
function snapshotWords(snapshot: SnapshotCard): string {
  if (snapshot.error) return t("snapshot.unreadable", { id: snapshot.id });
  const images = imageCount(snapshot.counts ?? {});
  return t("snapshot.option", {
    id: datasetName(snapshot) + " · " + snapshot.id,
    form: t(`snapshot.form.${snapshot.form}`),
    images,
  });
}

export const emptyDraft = { name: "", goal: "", from: "", task: "", snapshot: "" };

/** How an experiment made now would be scored (the server's preview of experiment_create: the
 * default for a new one, the origin's for a variation), so a person sees it before making it
 * (definition 16). Another scoring is asked of the reception. */
export function NewExperiment({
  experiments,
  snapshots,
  shelf,
  initial,
  draft,
  change,
}: {
  experiments: Experiment[];
  /** null while they are being read: "none yet" is said only of what was read. */
  snapshots: SnapshotCard[] | null;
  shelf: ShelfModel[] | null;
  initial?: string;
  draft: typeof emptyDraft;
  change: (draft: typeof emptyDraft) => void;
}) {
  const readable = (snapshots ?? []).filter((s) => !s.error);
  // The task first (D14): the one of the first snapshot that can be read, until one is chosen.
  const { name, goal, from, task: picked, snapshot } = draft;
  const preset = readable.find((s) => s.id === initial);
  const task: Task =
    (picked as Task) || TASK_OF_FORM[(preset ?? readable[0])?.form ?? ""] || TASKS[0];
  const [busy, setBusy] = useState(false);
  const ofTask = taskSnapshots(
    preset ? [preset] : (snapshots ?? []),
    task,
    snapshot || initial || "",
  );
  // A variation keeps its experiment's snapshot (definition 2), so its task too.
  const chosen = from ? null : ofTask.chosen;
  const source = experiments.find((e) => e.id === from);
  const dataId = source?.snapshot_id ?? chosen;
  const actualTask = (source?.scoring.values.task ?? task) as Task;
  const result = usePosted<{
    preview: { scoring: Scoring; snapshot: SnapshotCard; remarked?: Remarked[] };
  }>(dataId ? "/v1/library/proposals/preview" : null, {
    tool: "experiment_create",
    args: {
      name: "-",
      snapshot_id: chosen,
      from_experiment_id: from || null,
      ...(from ? {} : { scoring: { task } }),
    },
    title: "-",
    reason: "-",
  });
  const scoring = result.previous ? null : result.data?.preview;
  const ready = !!(name.trim() && dataId && scoring && !busy);
  async function make() {
    setBusy(true);
    try {
      const made = await api<Experiment>("/v1/experiments", {
        body: {
          name: name.trim(),
          snapshot_id: chosen,
          from_experiment_id: from || null,
          goal: goal.trim(),
          ...(from ? {} : { scoring: { task } }),
        },
      });
      toast.success(t("experiment.new.done", { name: calledName(made) }));
      change(emptyDraft);
      void queryClient.invalidateQueries();
      go(page(made.id, "purpose"));
    } catch (reason) {
      toast.error(errorText(reason));
    } finally {
      setBusy(false);
    }
  }
  if (initial && snapshots && !preset)
    return <p className="text-failed">{t("library.data.missing")}</p>;
  return (
    <form
      aria-label={t("experiment.new.title")}
      className="mx-auto flex w-full max-w-[52rem] flex-col gap-4 rounded-lg border border-line bg-surface p-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void make();
      }}
    >
      <label className="flex flex-col gap-1">
        <span className="text-small text-muted-foreground">{t("experiment.new.task")}</span>
        <select
          value={from ? "" : task}
          disabled={Boolean(from)}
          onChange={(e) => change({ ...draft, task: e.target.value })}
          className="min-h-11 min-w-0 max-w-full rounded-md border border-line bg-surface px-2 py-1 disabled:opacity-60"
        >
          {from && <option value="">{t("experiment.new.taskKept")}</option>}
          {TASKS.filter((kind) => !preset || preset.tasks?.includes(kind)).map((kind) => (
            <option key={kind} value={kind}>
              {t(`task.${kind}`)}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-2.5 @min-[40rem]/library:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-small text-muted-foreground">{t("experiment.new.name")}</span>
          <input
            value={name}
            onChange={(e) => change({ ...draft, name: e.target.value })}
            className="min-h-11 min-w-0 max-w-full rounded-md border border-line bg-surface px-2 py-1"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-small text-muted-foreground">{t("experiment.new.from")}</span>
          <select
            value={from}
            onChange={(e) => change({ ...draft, from: e.target.value })}
            className="min-h-11 min-w-0 max-w-full rounded-md border border-line bg-surface px-2 py-1"
          >
            <option value="">{t("experiment.new.fromNone")}</option>
            {experiments
              .filter((e) => !preset || e.snapshot_id === preset.id)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {calledName(e)}
                </option>
              ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-small text-muted-foreground">{t("experiment.new.snapshot")}</span>
          <select
            value={from ? "" : (chosen ?? "")}
            disabled={Boolean(from || preset)}
            onChange={(e) => change({ ...draft, snapshot: e.target.value })}
            className="min-h-11 min-w-0 max-w-full rounded-md border border-line bg-surface px-2 py-1 disabled:opacity-60"
          >
            {from && <option value="">{t("experiment.new.snapshotKept")}</option>}
            {ofTask.of.map((s) => (
              <option key={s.id} value={s.id}>
                {snapshotWords(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-small text-muted-foreground">{t("experiment.new.goal")}</span>
          <input
            value={goal}
            placeholder={from ? t("experiment.new.goalKept") : ""}
            onChange={(e) => change({ ...draft, goal: e.target.value })}
            className="min-h-11 min-w-0 max-w-full rounded-md border border-line bg-surface px-2 py-1"
          />
        </label>
      </div>
      {dataId && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-small">
            <span>{t("library.data.title")}</span>
            {shelf && (
              <Button
                variant="link"
                className="min-h-10"
                onClick={() => go({ screen: "library", section: "shelf", task: actualTask })}
              >
                {t("library.new.models", { count: taskShelf(shelf, actualTask).length })}
              </Button>
            )}
          </div>
          <LibraryImages key={dataId} id={dataId} />
        </div>
      )}
      {result.error && <p className="m-0 text-failed">{errorText(result.error)}</p>}
      {scoring && (
        <details className="rounded-md bg-sheet px-3 py-2 text-body">
          <summary className="cursor-pointer py-1 text-action">
            {t("experiment.new.scoring")} · {t(`figure.axis.${scoring.scoring.values.metric}`)}
          </summary>
          <p className="my-2 text-small">{t("experiment.new.fixed")}</p>
          <Rows rows={scoringRows(scoring.scoring, scoring.snapshot)} />
          {scoring.remarked && scoring.remarked.length > 0 && (
            <>
              <span className="mt-1 text-small text-muted-foreground">{t("remarked.title")}</span>
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {remarkedLines(scoring.remarked).map((line) => (
                  <li key={line} className="[overflow-wrap:anywhere]">
                    {line}
                  </li>
                ))}
              </ul>
            </>
          )}
        </details>
      )}
      {!from && snapshots !== null && readable.length === 0 && (
        <p className="m-0 text-body text-muted-foreground">{t("experiment.new.noSnapshot")}</p>
      )}
      {!from && readable.length > 0 && ofTask.of.length === 0 && (
        <p className="m-0 text-body text-muted-foreground">
          {t("experiment.new.noSnapshotOfTask", { task: t(`task.${task}`) })}
        </p>
      )}
      <span>
        <Button
          type="submit"
          className="pointer-coarse:min-h-[44px]"
          variant="primary"
          disabled={busy || !ready}
        >
          {t("experiment.new.make")}
        </Button>
      </span>
    </form>
  );
}
