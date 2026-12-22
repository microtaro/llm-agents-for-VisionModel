import type { Experiment, LibraryActivity, LibraryTrial, SnapshotCard } from "@/api/types";
import { ArrowRight, ChevronRight } from "lucide-react";
import { t } from "@/i18n";
import { datasetName, datasets, matchesDataset, type Dataset } from "@/lib/datasets";
import { calledName, imageCount, libraryFocus } from "@/lib/library";
import { go } from "@/lib/route";
import { useDatasetSearch } from "@/lib/viewState";
import { page } from "@/lib/workspace";
import { cardGrid, resultText } from "./LibraryCards";
import { LibraryImages } from "./LibraryImages";
import { DatasetDetail } from "./DatasetDetail";
import { DatasetHeading } from "./DatasetLink";

function ExperimentLink({
  experiment: e,
  trials,
  compact,
}: {
  experiment: Experiment;
  trials?: LibraryTrial[];
  compact: boolean;
}) {
  const { latest, model } = libraryFocus(e, trials ?? []);
  const open = () =>
    go(
      latest
        ? page(e.id, "experiment", { trial: latest.number, area: "overview" })
        : page(e.id, "purpose"),
    );
  const metric = e.scoring.values.metric;
  const title = calledName(e);
  return (
    <li
      className={
        compact
          ? "flex min-w-0"
          : "grid items-center gap-x-3 py-1 @min-[600px]/library:grid-cols-[1.1fr_1fr]"
      }
    >
      <button
        type="button"
        title={title}
        className="flex min-h-[44px] w-full min-w-0 cursor-pointer items-center gap-2 rounded-md text-left text-body hover:bg-hover"
        onClick={open}
      >
        <span className="shrink-0 font-semibold tabular-nums text-muted-foreground">
          #{e.number}
        </span>
        <span className={compact ? "truncate text-action" : "text-action [overflow-wrap:anywhere]"}>
          {e.name}
        </span>
        {compact && <ChevronRight aria-hidden className="ml-auto size-4 shrink-0 text-action" />}
      </button>
      {!compact && (
        <div className="grid grid-cols-[1.4fr_auto_1fr] items-center gap-1 text-center text-body">
          <button
            type="button"
            className="min-h-[44px] min-w-0 cursor-pointer rounded-md text-action [overflow-wrap:anywhere] hover:bg-hover"
            onClick={() =>
              latest
                ? go(page(e.id, "experiment", { trial: latest.number, area: "structure" }))
                : open()
            }
          >
            <span className="block text-small text-muted-foreground">
              {latest
                ? t("library.models.latest", { number: latest.number })
                : t("library.activity.candidate")}
            </span>
            {trials ? model : "…"}
          </button>
          <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
          <button
            type="button"
            onClick={open}
            className="min-h-[44px] cursor-pointer rounded-md text-action tabular-nums hover:bg-hover"
          >
            <span className="block text-small text-muted-foreground">
              {t(`figure.axis.${metric}`)}
            </span>
            <b>
              {!trials ? "…" : latest ? resultText(metric, latest) : t("library.activity.empty")}
            </b>
          </button>
        </div>
      )}
    </li>
  );
}

function openVersion(id: string) {
  go({ screen: "library", section: "data", item: id });
}

function DatasetCard({
  group,
  activity,
  selected,
  label,
}: {
  group: Dataset;
  activity: LibraryActivity | null;
  selected?: string;
  label?: string;
}) {
  const { versions, experiments } = group;
  const s = versions.find((v) => v.id === (selected ?? experiments[0]?.snapshot_id)) ?? versions[0];
  const used = selected ? experiments.filter((e) => e.snapshot_id === s.id) : experiments;
  if (s.error)
    return (
      <div role="alert" className="text-failed">
        {t("snapshot.unreadable", { id: s.id })}
      </div>
    );
  const total = s.counts && imageCount(s.counts);
  const name = datasetName(s);
  const links = used.map((e) => (
    <ExperimentLink key={e.id} compact={!selected} experiment={e} trials={activity?.[e.id]} />
  ));
  const uses = (
    <div
      className={
        selected ? "rounded-lg border border-line bg-surface p-4" : "border-t border-line pt-2"
      }
    >
      <div className="flex items-center justify-between gap-2">
        {selected && (
          <h3 className="m-0 text-lead">
            {t(versions.length > 1 ? "dataset.versionUses" : "library.data.uses")}
          </h3>
        )}
        <span className="text-small font-medium text-muted-foreground">
          {used.length ? t("library.count", { count: used.length }) : t("library.data.unused")}
        </span>
      </div>
      <ul className="m-0 list-none divide-y divide-line p-0">
        {selected ? links : links.slice(0, 2)}
      </ul>
      {!selected && links.length > 2 && (
        <details>
          <summary className="min-h-[44px] cursor-pointer py-3 text-body text-action">
            {t("dataset.otherExperiments", { count: used.length - 2 })}
          </summary>
          <ul className="m-0 list-none divide-y divide-line p-0">{links.slice(2)}</ul>
        </details>
      )}
    </div>
  );
  return selected ? (
    <section className="mx-auto flex w-full max-w-[68rem] flex-col gap-4" data-library-data={s.id}>
      <DatasetDetail key={s.id} snapshot={s} group={group} choose={openVersion} label={label} />
      {uses}
    </section>
  ) : (
    <article
      data-library-data={s.id}
      className="flex h-full min-w-0 flex-col gap-3 rounded-lg border border-line bg-surface p-3.5"
    >
      <button
        type="button"
        onClick={() => openVersion(s.id)}
        className="flex min-h-[44px] cursor-pointer flex-col gap-1 rounded-md text-left hover:bg-hover"
      >
        <span className="flex w-full items-center gap-2" title={name}>
          <DatasetHeading name={name} total={total} />
        </span>
        <span className="flex w-full flex-wrap items-center gap-2 text-small text-muted-foreground">
          <span className="rounded bg-selected px-2 py-0.5 text-selected-ink">
            {t(`snapshot.form.${s.form}`)}
          </span>
          {s.classes && t("library.data.labels", { count: s.classes.length })}
          {versions.length > 1 && (
            <b className="ml-auto text-action">
              {t("dataset.versions", { count: versions.length })}
            </b>
          )}
        </span>
      </button>
      <LibraryImages id={s.id} annotated />
      {uses}
    </article>
  );
}

export function Datasets({
  snapshots,
  selected,
  label,
  experiments,
  activity,
}: {
  snapshots: SnapshotCard[];
  selected?: string;
  label?: string;
  experiments: Experiment[];
  activity: LibraryActivity | null;
}) {
  const [query, setQuery] = useDatasetSearch();
  const groups = datasets(snapshots, experiments);
  if (selected) {
    const group = groups.find((g) => g.versions.some((s) => s.id === selected));
    return group ? (
      <DatasetCard group={group} activity={activity} selected={selected} label={label} />
    ) : (
      <p>{t("library.data.missing")}</p>
    );
  }
  if (!groups.length) return <p>{t("library.data.none")}</p>;
  const visible = query ? groups.filter((group) => matchesDataset(group, query)) : groups;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-auto text-lead font-semibold">
          {t("dataset.count", { count: visible.length })}
        </h2>
        <input
          type="search"
          className="min-h-[44px] w-72 max-w-full rounded-md border border-line bg-surface px-3 text-body"
          aria-label={t("dataset.search")}
          placeholder={t("dataset.search")}
          value={query ?? ""}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {!visible.length && (
        <p>
          {t("common.noneFound")}{" "}
          <button
            type="button"
            className="min-h-11 cursor-pointer text-action"
            onClick={() => setQuery(null)}
          >
            {t("common.clearFind")}
          </button>
        </p>
      )}
      <ul className={cardGrid}>
        {visible.map((group) => (
          <li className="min-w-0" key={group.versions[0].id}>
            <DatasetCard group={group} activity={activity} />
          </li>
        ))}
      </ul>
    </>
  );
}
