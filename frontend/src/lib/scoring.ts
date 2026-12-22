// How runs are scored, in words made from its values (definition 16: words are made from the
// values, never values from words). The values are the server's (scorings.values_of); the
// snapshot's classes give the names of the classes put together.
import type { Remarked, ScoredAs, Scoring, SnapshotCard } from "@/api/types";
import { t } from "@/i18n";
import { TASK_OF_FORM, type Task } from "@/lib/library";

/** [label, words] for each of the scoring's values, in the order a person reads them. A
 * scoring re-marking another experiment's runs (reference) decides nothing there: its main metric
 * is named alone. */
export function scoringRows(
  scoring: Scoring,
  snap?: SnapshotCard | null,
  reference = false,
): [string, string][] {
  const { values, names } = scoring;
  const at = (id: string) => snap?.class_ids?.indexOf(id) ?? -1;
  const nameOf = (id: string) => (at(id) >= 0 && snap?.classes ? snap.classes[at(id)] : id);
  // A group's classes in the snapshot's order (the values keep them in the id's order).
  const inOrder = (g: string[]) => [...g].sort((a, b) => at(a) - at(b));
  const together = values.groups.some((g) => g.length > 1);
  // The task is the scoring's: regions may be read as boxes, classes learnt as features.
  const task = values.task as Task;
  const own = snap?.form ? TASK_OF_FORM[snap.form] : task;
  const rows: [string, string][] = [
    [
      t("scoring.task"),
      own === task
        ? t(`task.${task}`)
        : t(task === "features" ? "scoring.task.readFeatures" : "scoring.task.read", {
            task: t(`task.${task}`),
            own: t(`task.${own}`),
          }),
    ],
    [
      t(task === "ocr" ? "scoring.fields" : "scoring.classes"),
      together
        ? values.groups
            .map((g, i) =>
              t("scoring.classes.group", {
                name: names[i],
                members: inOrder(g).map(nameOf).join(t("text.list")),
              }),
            )
            .join(t("text.list"))
        : t(task === "ocr" ? "scoring.fields.same" : "scoring.classes.same", {
            count: values.groups.length,
          }),
    ],
  ];
  if (values.probe !== undefined)
    rows.push([t("scoring.probe"), t(`scoring.probe.${values.probe}`)]);
  if (values.iou !== undefined)
    rows.push([t("scoring.iou"), t("scoring.iou.value", { iou: values.iou })]);
  if (values.count_score !== undefined)
    rows.push([
      t("scoring.countScore"),
      t("scoring.countScore.value", { score: values.count_score }),
    ]);
  rows.push([
    t("scoring.metric"),
    reference ? values.metric : t("scoring.metric.value", { metric: values.metric }),
  ]);
  rows.push([
    t("scoring.watch"),
    values.watch.length ? values.watch.join(t("text.list")) : t("scoring.watch.none"),
  ]);
  rows.push([t("scoring.key"), scoring.key]);
  return rows;
}

/** A scoring to choose by: its classes in words and its main metric. */
export function scoringLabel(scoring: Scoring, snap?: SnapshotCard | null): string {
  return t("scoredAs.option", {
    classes: scoringRows(scoring, snap)[1][1],
    metric: scoring.values.metric,
  });
}


export function scoringOwners(scoring: Scoring): string {
  return (scoring.experiments ?? [])
    .map((e) => t("scoredAs.experiment", { number: e.number, name: e.name }))
    .join(t("text.list"));
}

const fixed = (value: unknown) => (typeof value === "number" ? value.toFixed(3) : "—");

/** The runs scored again by another scoring (type scored_as), one row each: the trial, the run,
 * its own main metric, the other's main metric on val_select and val_watch, and the other's
 * watched metrics on val_select. */
export function scoredAsRows(seen: ScoredAs): [string, string[]][] {
  const watched = seen.scoring.values.watch;
  return seen.trials.flatMap((trial) =>
    trial.runs.map((run): [string, string[]] => [
      `${trial.trial}-${run.run}`,
      [
        t("trial.number", { number: trial.trial }),
        String(run.run),
        fixed(run.own),
        fixed(run.val_select[seen.metric]),
        fixed(run.val_watch[seen.metric]),
        watched.length
          ? watched.map((m) => `${m} ${fixed(run.val_select[m])}`).join(t("text.list"))
          : t("scoring.watch.none"),
      ],
    ]),
  );
}

/** The models already on the snapshot, re-marked by the scoring an experiment would be made with
 * (definition 16): one line each, its best trial by that scoring beside its own, or why not. */
export function remarkedLines(remarked: Remarked[]): string[] {
  return remarked.map((r) => {
    const experiment = t("scoredAs.experiment", {
      number: r.experiment.number,
      name: r.experiment.name,
    });
    const own = { own_metric: r.own_metric, own: fixed(r.own) };
    if (r.missing) return t(`remarked.${r.missing}`, { experiment, trial: r.trial, ...own });
    return t("remarked.line", {
      experiment,
      trial: r.trial,
      metric: r.metric,
      value: fixed(r.mean),
      ...own,
    });
  });
}
