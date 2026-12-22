import { useState } from "react";
import type {
  Experiment,
  LibraryActivity,
  ObjectSet,
  Shown,
  ShelfModel,
  SnapshotCard,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { LookingAt } from "@/lib/talk";
import { snapshotView } from "@/lib/datasets";
import { errorText } from "@/lib/errorText";
import { arrange, type Order, TASKS } from "@/lib/library";
import { go, type LibraryRoute, type Route } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { useLastExperiment, useLibraryFind } from "@/lib/viewState";
import { cardGrid, ExperimentCard } from "./LibraryCards";
import { Datasets } from "./Datasets";
import { LibraryShell } from "./LibraryShell";
import { emptyDraft, NewExperiment } from "./NewExperiment";
import { ShelfSection } from "./ShelfSection";
import { LibraryPapers } from "./Papers";

function Experiments({
  experiments,
  snapshots,
  activity,
}: {
  experiments: Experiment[];
  snapshots: SnapshotCard[];
  activity: LibraryActivity | null;
}) {
  const [found, setFound] = useLibraryFind();
  const { query, task = "" } = found;
  const order = (["new", "old", "name"].includes(found.order) ? found.order : "new") as Order;
  const shown = arrange(experiments, query, order).filter(
    (e) => !task || e.scoring.values.task === task,
  );
  const [now] = useLastExperiment();
  const byId = new Map(experiments.map((e) => [e.id, e]));
  const data = new Map(snapshots.map((s) => [s.id, s]));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 mr-auto text-lead font-semibold">
          {query || task
            ? t("library.found", { count: shown.length, total: experiments.length })
            : t("library.count", { count: experiments.length })}
        </h2>
        <input
          type="search"
          aria-label={t("library.search")}
          placeholder={t("library.search")}
          value={query}
          onChange={(e) => setFound({ ...found, query: e.target.value })}
          className="min-h-10 w-52 max-w-full rounded-md border border-line bg-surface px-3 text-body"
        />
        <select
          aria-label={t("library.task")}
          value={task}
          onChange={(e) => setFound({ ...found, task: e.target.value })}
          className="min-h-10 max-w-full rounded-md border border-line bg-surface px-2 text-body"
        >
          <option value="">{t("library.allTasks")}</option>
          {TASKS.filter((k) => experiments.some((e) => e.scoring.values.task === k)).map((k) => (
            <option key={k} value={k}>
              {t(`library.short.${k}`)}
            </option>
          ))}
        </select>
        <select
          aria-label={t("library.order")}
          value={order}
          onChange={(e) => setFound({ ...found, order: e.target.value })}
          className="min-h-10 max-w-full rounded-md border border-line bg-surface px-2 text-body"
        >
          {(["new", "old", "name"] as const).map((o) => (
            <option key={o} value={o}>
              {t(`library.order.${o}`)}
            </option>
          ))}
        </select>
      </div>
      {!experiments.length ? (
        <p className="m-0 text-muted-foreground">{t("library.empty")}</p>
      ) : (
        !shown.length && (
          <p className="m-0 flex items-center gap-2 text-muted-foreground">
            {t("common.noneFound")}
            <Button size="small" onClick={() => setFound({ query: "", order })}>
              {t("common.clearFind")}
            </Button>
          </p>
        )
      )}
      <ul className={cardGrid}>
        {shown.map((e) => (
          <ExperimentCard
            key={e.id}
            experiment={e}
            data={data.get(e.snapshot_id)}
            trials={activity?.[e.id]}
            from={e.from_experiment_id ? byId.get(e.from_experiment_id) : undefined}
            chosen={now === e.id}
          />
        ))}
      </ul>
    </>
  );
}

export function Library({ route }: { route: Route }) {
  const here: LibraryRoute = route.screen === "library" ? route : { screen: "library" };
  const { papers, section, item } = here;
  const models = section === "models" || section === "shelf";
  const browsing = !papers && route.screen === "library";
  const list = useApi<{ experiments: Experiment[] }>(browsing ? "/v1/experiments" : null);
  const shelf = useApi<ObjectSet<ShelfModel>>(
    browsing && (models || section === "new") ? "/v1/objects/shelf_model" : null,
  );
  const snapshots = useApi<ObjectSet<SnapshotCard>>(
    browsing && !models ? "/v1/objects/snapshot" : null,
  );
  const activity = useApi<LibraryActivity>(
    browsing && section !== "new" ? "/v1/library/activity" : null,
  );
  const [drafts, setDrafts] = useState<Record<string, typeof emptyDraft>>({});
  const draftKey = item ?? "";
  const experiments = list.data?.experiments ?? [];
  const data = snapshots.data?.items;
  const selectedData = section === "data" ? data?.find((s) => s.id === item) : undefined;
  const openPapers = (where: Shown["where"]) => go({ screen: "library", papers: where });
  const showing: LookingAt["showing"] =
    item &&
    section === "models" &&
    activity.data &&
    Object.values(activity.data).some((rows) => rows.some((trial) => trial.model === item))
      ? { type: "experiment" as const, where: { model: item }, title: item.slice(0, 200) }
      : item && section === "shelf" && shelf.data?.items.some((m) => m.name === item)
        ? { type: "shelf_model" as const, id: item, where: {}, title: item }
        : selectedData
          ? snapshotView(selectedData, here.label)
          : undefined;
  return (
    <LibraryShell route={here} settings={route.screen === "settings"} showing={showing}>
      {papers ? (
        <main className="px-5 py-3">
          <LibraryPapers where={papers} open={openPapers} />
        </main>
      ) : (
        <main
          data-library-view={section ?? "data"}
          className="@container/library mx-auto flex max-w-[1360px] min-w-0 flex-col gap-4 px-5 pt-4 pb-10 max-[640px]:px-3"
        >
          {[list, snapshots, shelf, activity].map(
            (query, i) =>
              query.error && (
                <p role="alert" className="m-0 flex items-center gap-3 text-failed" key={i}>
                  {errorText(query.error)}
                  <Button size="small" onClick={query.reload}>
                    {t("library.retry")}
                  </Button>
                </p>
              ),
          )}
          {(list.loading ||
            (models && (section === "shelf" ? shelf.loading : activity.loading))) && (
            <p>{t("desk.loading")}</p>
          )}
          {list.data && section === "experiments" && (
            <Experiments
              experiments={experiments}
              snapshots={data ?? []}
              activity={activity.data}
            />
          )}
          {section === "new" && (
            <NewExperiment
              experiments={experiments}
              draft={drafts[draftKey] ?? emptyDraft}
              change={(draft) => setDrafts({ ...drafts, [draftKey]: draft })}
              initial={item}
              snapshots={data ?? null}
              shelf={shelf.data?.items ?? null}
            />
          )}
          {(!section || section === "data") &&
            (snapshots.loading ? (
              <p>{t("judged.loading")}</p>
            ) : (
              data &&
              list.data && (
                <Datasets
                  snapshots={data}
                  selected={item}
                  label={here.label}
                  experiments={experiments}
                  activity={activity.data}
                />
              )
            ))}
          {models && !list.loading && (section === "shelf" ? shelf.data : activity.data) && (
            <ShelfSection
              route={here}
              models={shelf.data?.items ?? null}
              experiments={experiments}
              activity={activity.data}
            />
          )}
        </main>
      )}
    </LibraryShell>
  );
}
