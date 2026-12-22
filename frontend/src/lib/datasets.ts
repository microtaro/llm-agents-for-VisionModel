import type { Experiment, SnapshotCard } from "@/api/types";
import type { LookingAt } from "./talk";
import { t } from "@/i18n";
import { calledName } from "./library";

export interface Dataset {
  versions: SnapshotCard[];
  experiments: Experiment[];
}

export function datasetName(s: SnapshotCard): string {
  const info = s.source?.info as Record<string, unknown> | undefined;
  const source = s.source?.dataset;
  const scenes = s.source?.scenes;
  const titleCandidates = [
    info?.title,
    info?.name,
    s.source?.name,
    Array.isArray(scenes) && scenes.length === 1 ? scenes[0] : null,
    // The COCO and values importers record the format here, not a collection name.
    source === "coco" || source === "values" ? null : source,
    info?.description,
  ];
  for (const title of titleCandidates)
    if (typeof title === "string" && title.trim()) return title.trim();
  const labels = s.classes ?? [];
  if (!labels.length) return t("dataset.unnamed", { id: s.id });
  return labelNames(labels);
}

export function labelNames(labels: string[]) {
  const first = labels.slice(0, 3).join(t("text.list"));
  return labels.length > 3 ? t("dataset.moreNames", { first, count: labels.length - 3 }) : first;
}

/** The only evidence for sharing the pictures is identical image membership.
 * An unreadable or empty snapshot stays separate, even if its source name matches. */
export function datasets(snapshots: SnapshotCard[], experiments: Experiment[]) {
  const groups = new Map<string, Dataset>();
  const bySnapshot = new Map<string, Dataset>();
  for (const s of snapshots) {
    const key = !s.error && s.image_set ? s.image_set : "snapshot/" + s.id;
    const group: Dataset = groups.get(key) ?? { versions: [], experiments: [] };
    group.versions.push(s);
    groups.set(key, group);
    bySnapshot.set(s.id, group);
  }
  for (const e of experiments) bySnapshot.get(e.snapshot_id)?.experiments.push(e);
  return [...groups.values()];
}

export function matchesDataset(group: Dataset, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/);
  const text = [
    ...group.versions.flatMap((s) => [
      s.id,
      datasetName(s),
      s.source?.dataset,
      ...(s.classes ?? []),
      s.form && t(`snapshot.form.${s.form}`),
    ]),
    ...group.experiments.map(calledName),
  ]
    .join(" ")
    .toLowerCase();
  return words.every((word) => text.includes(word));
}

export function trainingLabels(s: SnapshotCard) {
  const stats = s.training;
  if (!stats) return [];
  return (s.class_ids ?? []).map((id, i) => ({
    id,
    name: s.classes?.[i] ?? id,
    count: stats.by_label[id],
  }));
}

/** A link in the reception's chat must describe and reopen exactly the samples in view. */
export function snapshotView(s: SnapshotCard, label?: string): LookingAt["showing"] {
  const current = trainingLabels(s).find((l) => l.id === label);
  return {
    type: "snapshot",
    id: s.id,
    title: [datasetName(s), current?.name].filter(Boolean).join(" · ").slice(0, 200),
    where: current ? { label_id: current.id } : {},
  };
}

/** Compare only evidence the two versions have in common. Different membership
 * in train alone changes the training annotation digest. */
export function versionDifference(selected: SnapshotCard, other: SnapshotCard) {
  if (selected.id === other.id) return t("dataset.selected");
  if (selected.form !== other.form) return t("dataset.formChanged");
  if (selected.partition !== other.partition) return t("dataset.splitChanged");
  if (JSON.stringify(selected.classes) !== JSON.stringify(other.classes))
    return t("dataset.namesChanged");
  if (
    selected.training_annotation_key &&
    other.training_annotation_key &&
    selected.training_annotation_key !== other.training_annotation_key
  )
    return t("dataset.labelsChanged");
  return t("dataset.sameSplit");
}
