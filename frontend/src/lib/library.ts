// The library's list: experiments whose name or goal holds the words typed, newest, oldest or by
// name (annotation's lib/library.ts).
import type { Experiment, LibraryTrial, LibraryActivity } from "@/api/types";
import { t } from "@/i18n";

export type Order = "new" | "old" | "name";

/** Size of the fixed dataset. The number actually used in a run belongs to that run. */
export function imageCount(counts: Record<string, number>) {
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

/** An experiment as people call it, its number and name, "#3" before it. */
export function calledName(e: { number: number; name: string }): string {
  return t("experiment.called", { number: String(e.number), name: e.name });
}

export function arrange(experiments: Experiment[], query: string, order: Order): Experiment[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = experiments.filter((e) =>
    words.every((w) => `${e.name} ${e.plan.goal ?? ""}`.toLowerCase().includes(w)),
  );
  return [...found].sort((a, b) =>
    order === "name"
      ? a.name.localeCompare(b.name, "ja")
      : order === "old"
        ? a.created_at.localeCompare(b.created_at)
        : b.created_at.localeCompare(a.created_at),
  );
}


export type Task = "classification" | "detection" | "segmentation" | "features" | "ocr";
export const TASKS: Task[] = ["classification", "detection", "segmentation", "features", "ocr"];

/** The task a snapshot's labels go to (tasks.py): its label form's. */
export const TASK_OF_FORM: Record<string, Task> = {
  image_class: "classification",
  boxes: "detection",
  masks: "segmentation",
  values: "ocr",
};

/** A task's snapshots, and the one chosen: the one picked when it is the task's, else its first
 * (none: the task has no snapshot yet). */
export function taskSnapshots<
  S extends { id: string; form?: string; tasks?: string[]; error?: unknown },
>(snapshots: S[], task: Task, picked: string): { of: S[]; chosen: string } {
  // The tasks a snapshot's labels can be scored as are the server's (tasks.READS): regions can
  // be read as their boxes alone.
  const of = snapshots.filter((s) => !s.error && (s.tasks ?? []).includes(task));
  return { of, chosen: of.find((s) => s.id === picked)?.id ?? of[0]?.id ?? "" };
}

/** The task's shelf: each model it can use, with how. */
export function taskShelf<M extends { name: string; uses: Record<string, string>; state: string }>(
  models: M[],
  task: Task,
): { name: string; as: string }[] {
  // Only usable models: one being checked, failed or taken off is not a candidate (shelf.py).
  return models
    .filter((m) => m.uses[task] && m.state === "usable")
    .map((m) => ({ name: m.name, as: m.uses[task] }));
}

export interface ModelRecord {
  experiment: Experiment;
  trials: LibraryTrial[];
}

/** Match the recorded backbone exactly. Same name is not proof of identical weights.
 * A model listed only in a plan has no trial here. */
export function modelRecords(experiments: Experiment[], activity: LibraryActivity) {
  const byName = new Map<string, ModelRecord[]>();
  for (const experiment of experiments) {
    const groups = new Map<string, LibraryTrial[]>();
    for (const trial of activity[experiment.id] ?? []) {
      if (!trial.model) continue;
      const group = groups.get(trial.model) ?? [];
      group.push(trial);
      groups.set(trial.model, group);
    }
    for (const [name, trials] of groups) {
      const records = byName.get(name) ?? [];
      records.push({ experiment, trials });
      byName.set(name, records);
    }
  }
  return byName;
}

/** Never show an earlier model or score as the latest trial's. */
export function libraryFocus(experiment: Experiment, trials: LibraryTrial[]) {
  const latest = trials.at(-1);
  const candidates = experiment.plan.policy?.candidates ?? [];
  const model = latest
    ? (latest.model ?? t("library.activity.unknown"))
    : candidates.length === 1
      ? candidates[0]
      : candidates.length
        ? t("library.activity.candidates", { count: candidates.length })
        : t("library.activity.noModel");
  return { latest, model };
}
