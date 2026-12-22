import { go } from "@/lib/route";
import type { SnapshotCard } from "@/api/types";
import { t } from "@/i18n";
import {
  datasetName,
  labelNames,
  trainingLabels,
  versionDifference,
  type Dataset,
} from "@/lib/datasets";
import { imageCount } from "@/lib/library";
import { LibraryImages } from "./LibraryImages";

const splits = ["train", "val_select", "val_watch", "test"] as const;

function Splits({ counts }: { counts: Record<string, number> }) {
  const total = imageCount(counts);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between text-body font-medium">
        <span>{t("library.data.splits")}</span>
        <span>{t("library.data.count", { count: total })}</span>
      </div>
      <div className="mb-2 flex h-3 overflow-hidden rounded-sm" aria-hidden>
        {splits.map((s, i) => (
          <span
            key={s}
            style={{ flex: counts[s] ?? 0, backgroundColor: "var(--chart-" + (i + 1) + ")" }}
          />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-small">
        {splits.map((s, i) => (
          <div key={s} className="flex items-center gap-1.5">
            <span
              className="size-2.5 shrink-0 rounded-sm"
              aria-hidden
              style={{ backgroundColor: "var(--chart-" + (i + 1) + ")" }}
            />
            {t(`snapshot.split.${s}`)}
            <b className="ml-auto">{counts[s] ?? "—"}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function Versions({
  group,
  snapshot,
  choose,
}: {
  group: Dataset;
  snapshot: SnapshotCard;
  choose: (id: string) => void;
}) {
  if (group.versions.length === 1) return null;
  return (
    <section>
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h3 className="m-0 text-body font-semibold">
          {t("dataset.shared", { count: group.versions.length })}
        </h3>
        <span className="text-small text-muted-foreground">{t("dataset.compareToSelected")}</span>
      </div>
      <div className="grid gap-2 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
        {group.versions.map((v) => (
          <button
            type="button"
            key={v.id}
            data-version={v.id}
            aria-pressed={v.id === snapshot.id}
            className="min-h-[44px] min-w-0 cursor-pointer rounded-md border border-line bg-surface px-3 py-2 text-left text-body hover:bg-hover aria-pressed:border-action aria-pressed:bg-selected aria-pressed:text-selected-ink"
            onClick={() => {
              if (v.id !== snapshot.id) choose(v.id);
            }}
          >
            <span className="mb-1 block text-small text-muted-foreground">
              {versionDifference(snapshot, v)}
            </span>
            <span className="block truncate font-semibold">
              {labelNames(v.classes ?? []) || t("dataset.fixed", { id: v.id })}
            </span>
            <span>{t(`snapshot.form.${v.form}`)}</span>
            <span className="ml-3">
              {t("library.count", {
                count: group.experiments.filter((e) => e.snapshot_id === v.id).length,
              })}
            </span>
            <span className="block text-small">
              {v.counts && t("dataset.trainingImages", { count: v.counts.train })}
              {" · "}
              {v.id}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function DatasetDetail({
  snapshot: s,
  group,
  choose,
  label: requested,
}: {
  snapshot: SnapshotCard;
  group: Dataset;
  choose: (id: string) => void;
  label?: string;
}) {
  const filter = (label?: string) =>
    go({ screen: "library", section: "data", item: s.id, label }, "select");
  const labels = trainingLabels(s);
  const stats = s.training;
  const biggest = labels.reduce((largest, l) => Math.max(largest, l.count), 1);
  const chosen = labels.find((l) => l.id === requested);
  const label = chosen?.id;
  const source = s.source?.dataset;
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="m-0 text-title [overflow-wrap:anywhere]">{datasetName(s)}</h2>
        <span className="rounded bg-selected px-2 py-0.5 text-small text-selected-ink">
          {t(`snapshot.form.${s.form}`)}
        </span>
        {group.versions.length === 1 && (
          <span className="ml-auto text-small text-muted-foreground">
            {t("dataset.fixed", { id: s.id })}
          </span>
        )}
      </div>
      <Versions group={group} snapshot={s} choose={choose} />
      <div className="grid items-start gap-4 @min-[598px]/library:grid-cols-[1.05fr_1fr] @min-[740px]/library:grid-cols-[1.25fr_1fr]">
        <section className="min-w-0 rounded-lg border border-line bg-surface p-4">
          <div className="mb-3 flex min-h-9 flex-wrap items-center gap-2">
            <h3 className="m-0 mr-auto text-lead">{t("library.data.title")}</h3>
            {chosen && (
              <button
                type="button"
                className="min-h-[44px] max-w-full cursor-pointer rounded bg-selected px-2 py-1 text-body text-selected-ink [overflow-wrap:anywhere]"
                onClick={() => filter(undefined)}
              >
                {t("dataset.clearLabel", { name: chosen.name })}
              </button>
            )}
          </div>
          <LibraryImages key={label ?? ""} id={s.id} count={6} annotated labelId={label} />
          {typeof source === "string" &&
            source !== "coco" &&
            source !== "values" &&
            source !== datasetName(s) && (
              <div className="mt-3 text-small text-muted-foreground [overflow-wrap:anywhere]">
                {t("dataset.source", { name: source })}
              </div>
            )}
        </section>
        <section className="flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-surface p-4">
          {s.counts && <Splits counts={s.counts} />}
          {stats && (
            <div className="border-t border-line pt-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 text-body font-semibold">
                  {t("dataset.labels", { count: s.counts?.train ?? "—" })}
                </h3>
                <span className="text-small text-muted-foreground">
                  {t("library.data.labels", { count: labels.length })}
                </span>
              </div>
              <div className="max-h-64 overflow-y-auto">
                {labels.map((l) => (
                  <button
                    type="button"
                    key={l.id}
                    data-training-label={l.id}
                    disabled={l.count === 0}
                    aria-pressed={label === l.id}
                    onClick={() => filter(label === l.id ? undefined : l.id)}
                    className="grid min-h-[44px] w-full cursor-pointer grid-cols-[minmax(4rem,2fr)_3fr_auto] items-center gap-2 rounded px-1 text-left text-body hover:bg-hover disabled:cursor-default aria-pressed:bg-selected"
                  >
                    <span className="text-action [overflow-wrap:anywhere]">{l.name}</span>
                    <span className="h-2.5 overflow-hidden rounded-sm bg-sheet">
                      <span
                        className="block h-full rounded-sm bg-[var(--chart-1)]"
                        style={{ width: (100 * l.count) / biggest + "%" }}
                      />
                    </span>
                    <b className="text-right tabular-nums">
                      {t(`dataset.units.${stats.unit}`, { count: l.count })}
                    </b>
                  </button>
                ))}
              </div>
              {stats.empty_images != null && stats.empty_images > 0 && (
                <p className="mb-0 mt-2 text-small">
                  {t("dataset.emptyImages", { count: stats.empty_images })}
                </p>
              )}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
