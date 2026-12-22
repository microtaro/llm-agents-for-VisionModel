import { ChevronRight, Layers3, LibraryBig } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import type { Experiment, LibraryActivity, ShelfModel } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { t, useLang } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { calledName, modelRecords, type ModelRecord, TASKS } from "@/lib/library";
import { FOLDED } from "@/lib/modelChoice";
import { go, type LibraryRoute } from "@/lib/route";
import { canRetire, catalogGroups, SHELF_STATES, shelfCounts } from "@/lib/shelf";
import { queryClient } from "@/lib/useApi";
import { useModelFind } from "@/lib/viewState";
import { page } from "@/lib/workspace";
import { cardGrid, resultText, TrialScores } from "./LibraryCards";
import { LibraryImages } from "./LibraryImages";

const line =
  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1 text-left text-body hover:bg-hover";
const field = "min-h-10 max-w-full rounded-md border border-line bg-surface px-2 text-body";

function roleColor(role: string) {
  if (FOLDED.includes(role)) return "var(--chart-4)";
  return role === "autoencoder" ? "var(--chart-3)" : "var(--chart-1)";
}

function recorded(name: string) {
  go({ screen: "library", section: "models", item: name });
}

/** A name collects uses, not a single set of weights. A score and the structure
 * always open the specific trial from which they came. */
function Uses({ uses, expanded }: { uses: ModelRecord[]; expanded: boolean }) {
  return (
    <div className="flex flex-col gap-3">
      {(expanded ? uses : uses.slice(0, 2)).map(({ experiment: e, trials }) => {
        const latest = trials[trials.length - 1];
        const metric = e.scoring.values.metric;

        return (
          <div key={e.id} className="space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-20 shrink-0">
                <LibraryImages id={e.snapshot_id} count={1} />
              </div>
              <button
                type="button"
                className="flex min-h-16 min-w-0 flex-1 cursor-pointer flex-col justify-center gap-1 rounded-md text-left hover:bg-hover"
                onClick={() =>
                  go(
                    page(e.id, "experiment", {
                      trial: latest.number,
                      area: expanded ? "overview" : "structure",
                    }),
                  )
                }
              >
                <span className="line-clamp-2 text-body font-medium [overflow-wrap:anywhere]">
                  {calledName(e)}
                </span>
                <span className="flex w-full flex-wrap items-center gap-x-2 text-small text-muted-foreground">
                  {expanded ? (
                    t(`library.short.${e.scoring.values.task}`)
                  ) : (
                    <>
                      {t("trial.number", { number: latest.number })}
                      <span>
                        {t(`figure.axis.${metric}`)}{" "}
                        <b className="text-ink tabular-nums">{resultText(metric, latest)}</b>
                      </span>
                    </>
                  )}
                </span>
              </button>
            </div>
            {expanded && (
              <div className="rounded-md border border-line p-2">
                <TrialScores model experiment={e} trials={trials} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Specifications({ model: m }: { model: ShelfModel }) {
  const [asking, setAsking] = useState(false);
  const lang = useLang();
  async function retire() {
    setAsking(false);
    try {
      await api("/v1/library/shelf/" + encodeURIComponent(m.name) + "/retire", { body: {} });
      toast.success(t("shelf.retired", { name: m.name }));
      void queryClient.invalidateQueries();
    } catch (reason) {
      toast.error(errorText(reason));
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-surface p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-title">{m.name}</h2>
        <span className={m.state === "failed" ? "text-failed" : "text-muted-foreground"}>
          {m.state !== "usable" && m.why
            ? t("shelf.stateWhy", { state: t(`shelf.state.${m.state}`), why: m.why })
            : t(`shelf.state.${m.state}`)}
        </span>
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(130px,100%),1fr))] gap-2">
        {[
          [t("library.models.size"), m.params_m + "M"],
          [t("library.models.input"), m.px + "px"],
          [t("library.models.published"), t(`shelf.score.${m.score_of}`, { score: m.score })],
        ].map(([key, value]) => (
          <div key={key} className="rounded-md bg-sheet px-3 py-2">
            <div className="text-small text-muted-foreground">{key}</div>
            <b className="text-body">{value}</b>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {Object.entries(m.uses).map(([task, role]) => (
          <span
            className="rounded-md bg-selected px-2 py-1 text-small text-selected-ink"
            key={task}
          >
            {t("shelf.use", { task: t(`library.short.${task}`), as: t(`shelf.as.${role}`) })}
          </span>
        ))}
      </div>
      {m.note?.[lang] && <p className="m-0 text-body leading-relaxed">{m.note[lang]}</p>}
      <details className="border-t border-line pt-2 text-small">
        <summary className="cursor-pointer py-1 text-action">{t("library.models.source")}</summary>
        <div className="my-2">
          {m.library} · {m.source}
        </div>
        <div>{m.license}</div>
        {canRetire(m) && (
          <Button variant="danger" className="mt-4" onClick={() => setAsking(true)}>
            {t("shelf.retire")}
          </Button>
        )}
      </details>
      <Confirm
        open={asking}
        title={t("shelf.retireTitle", { name: m.name })}
        message={t("shelf.retireBody")}
        confirm={t("shelf.retire")}
        destructive
        onConfirm={() => void retire()}
        onCancel={() => setAsking(false)}
      />
    </div>
  );
}

function ModelDetails({
  name,
  models,
  experiments,
  uses,
  onShelf,
}: {
  name: string;
  models: ShelfModel[] | null;
  experiments: Experiment[];
  uses: ModelRecord[] | undefined;
  onShelf: boolean;
}) {
  const model = models?.find((m) => m.name === name);
  const planned = experiments.filter((e) => e.plan.policy?.candidates.includes(name));
  if ((onShelf && !models) || (!onShelf && !uses)) return <p>{t("judged.loading")}</p>;
  if (onShelf ? !model : !uses?.length) return <p>{t("library.models.missing")}</p>;
  return (
    <div data-library-model={name} className="mx-auto flex w-full max-w-[52rem] flex-col gap-4">
      {onShelf && model ? (
        <Specifications model={model} />
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="m-0 text-title [overflow-wrap:anywhere]">{name}</h2>
          {model && (
            <Button onClick={() => go({ screen: "library", section: "shelf", item: name })}>
              {t("library.models.details")}
            </Button>
          )}
        </div>
      )}
      {!!uses?.length && (
        <div className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-4">
          <h3 className="m-0 text-lead">{t("library.models.record")}</h3>
          <Uses uses={uses} expanded />
        </div>
      )}
      {!!planned.length && (
        <div className="rounded-lg border border-line bg-surface p-4">
          <h3 className="mt-0 mb-1 text-lead">{t("library.models.planned")}</h3>
          {planned.map((e) => (
            <button
              type="button"
              className={line + " text-action"}
              key={e.id}
              onClick={() => go(page(e.id, "purpose"))}
            >
              <span className="[overflow-wrap:anywhere]">{calledName(e)}</span>
              <ChevronRight className="size-4" aria-hidden />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Recorded({ records, query }: { records: Map<string, ModelRecord[]>; query: string }) {
  const shown = [...records].filter(([name]) => name.toLowerCase().includes(query));
  if (!shown.length) return <p>{t(query ? "library.models.none" : "library.models.empty")}</p>;
  return (
    <>
      <ul className={cardGrid}>
        {shown.map(([name, uses]) => (
          <li
            key={name}
            data-recorded-model={name}
            className="flex min-w-0 flex-col gap-3 self-start rounded-lg border border-line bg-surface p-3"
          >
            <button
              type="button"
              onClick={() => recorded(name)}
              className="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-md border-b border-line pb-2 text-left hover:bg-hover"
            >
              <b className="text-lead text-action [overflow-wrap:anywhere]">{name}</b>
              <span className="ml-auto shrink-0 text-small text-muted-foreground">
                {t("library.models.times", {
                  count: uses.reduce((n, r) => n + r.trials.length, 0),
                })}
              </span>
              <ChevronRight className="size-4 shrink-0 text-action" aria-hidden />
            </button>
            <Uses uses={uses} expanded={false} />
            {uses.length > 2 && (
              <Button variant="link" className="min-h-10" onClick={() => recorded(name)}>
                {t("library.models.all", { count: uses.length })}
              </Button>
            )}
          </li>
        ))}
      </ul>
      <p className="m-0 text-small text-muted-foreground">{t("library.models.byName")}</p>
    </>
  );
}

/** The benchmark labels belong to their columns, not to every row. Only
 * parameters share a scale across different benchmarks. */
function Catalog({ models, query, task }: { models: ShelfModel[]; query: string; task?: string }) {
  const filtered = models.filter((m) => m.name.toLowerCase().includes(query));
  const groups = catalogGroups(filtered, task);
  const largest = Math.max(
    1,
    ...filtered.filter((m) => !task || m.uses[task]).map((m) => m.params_m),
  );
  if (!task && !query)
    return (
      <div>
        <h2 className="m-0 mb-3 text-lead">{t("library.models.byTask")}</h2>
        <ul className={cardGrid}>
          {TASKS.map((kind) => {
            const roles = catalogGroups(filtered, kind);
            const total = roles.reduce((n, r) => n + r.count, 0);
            return (
              <li key={kind}>
                <button
                  data-shelf-task={kind}
                  type="button"
                  onClick={() => go({ screen: "library", section: "shelf", task: kind })}
                  className="flex h-full w-full cursor-pointer flex-col gap-3 rounded-lg border border-line bg-surface p-4 text-left hover:border-action"
                >
                  <span className="flex w-full items-center gap-2">
                    <b className="text-lead">{t(`library.short.${kind}`)}</b>
                    <span className="ml-auto text-body">
                      {t("library.models.count", { count: total })}
                    </span>
                    <ChevronRight className="size-4 text-action" aria-hidden />
                  </span>
                  <span
                    className="flex h-2.5 w-full overflow-hidden rounded-sm bg-line"
                    aria-hidden
                  >
                    {roles.map((r) => (
                      <span
                        key={r.as}
                        style={{
                          flex: r.count,
                          backgroundColor: roleColor(r.as),
                        }}
                      />
                    ))}
                  </span>
                  <span className="flex flex-wrap gap-x-4 gap-y-1 text-small">
                    {roles.map((r) => (
                      <span key={r.as} className="inline-flex items-center gap-1.5">
                        <span
                          className="size-2.5 shrink-0 rounded-sm"
                          aria-hidden
                          style={{
                            backgroundColor: roleColor(r.as),
                          }}
                        />
                        {t(`shelf.as.${r.as}`)} {r.count}
                      </span>
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  return (
    <>
      {task && (
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="m-0 mr-auto text-lead">{t(`library.short.${task}`)}</h2>
          <Button
            size="small"
            className="min-h-10"
            onClick={() => go({ screen: "library", section: "shelf" })}
          >
            {t("library.models.index")}
          </Button>
        </div>
      )}
      {!groups.length && <p>{t("library.models.none")}</p>}
      {groups.map((g) => (
        <details
          key={g.as}
          open={!!query || groups.length === 1 || !FOLDED.includes(g.as)}
          className="rounded-lg border border-line bg-surface p-3"
        >
          <summary className="cursor-pointer py-1 text-lead font-semibold">
            {g.as ? t(`shelf.as.${g.as}`) : t("shelf.section.title")} ·{" "}
            {t("library.models.count", { count: g.count })}
          </summary>
          {g.measures.map((group) => (
            <div key={group.key} className="mt-3" data-benchmark={group.key}>
              <div className="grid grid-cols-[minmax(0,1fr)_4rem_minmax(4.2rem,25%)_1rem] items-center gap-2 rounded bg-sheet px-2 py-1.5 text-small [overflow-wrap:anywhere]">
                <b>{t(`library.models.metric.${group.key}`)}</b>
                <span className="text-right">{t("library.models.published")}</span>
                <span className="text-right">{t("library.models.size")}</span>
              </div>
              {group.models.map((m) => (
                <button
                  key={m.name}
                  type="button"
                  data-catalog-model={m.name}
                  onClick={() => go({ screen: "library", section: "shelf", task, item: m.name })}
                  className="grid min-h-12 w-full cursor-pointer grid-cols-[minmax(0,1fr)_4rem_minmax(4.2rem,25%)_1rem] items-center gap-2 border-b border-line px-2 py-2 text-left text-body tabular-nums last:border-0 hover:bg-hover"
                >
                  <span className="min-w-0 font-medium text-action [overflow-wrap:anywhere]">
                    {m.name}
                    {m.state !== "usable" && (
                      <span
                        className={
                          "ml-2 text-small " +
                          (m.state === "failed" ? "text-failed" : "text-muted-foreground")
                        }
                      >
                        {t(`shelf.state.${m.state}`)}
                      </span>
                    )}
                  </span>
                  <b className="text-right">{m.score}</b>
                  <span className="flex flex-col items-end gap-1 text-small">
                    {m.params_m}M
                    <span className="h-1.5 w-full overflow-hidden rounded-sm bg-line" aria-hidden>
                      <span
                        className="block h-full bg-action"
                        style={{ width: (m.params_m / largest) * 100 + "%" }}
                      />
                    </span>
                  </span>
                  <ChevronRight className="size-4 text-action" aria-hidden />
                </button>
              ))}
            </div>
          ))}
        </details>
      ))}
    </>
  );
}

export function ShelfSection({
  route,
  models,
  experiments,
  activity,
}: {
  route: LibraryRoute;
  models: ShelfModel[] | null;
  experiments: Experiment[];
  activity: LibraryActivity | null;
}) {
  const onShelf = route.section === "shelf";
  const task = TASKS.find((k) => k === route.task);
  const [found, set] = useModelFind(route.section ?? "models", task);
  const query = found.query.trim().toLowerCase();
  const records = activity ? modelRecords(experiments, activity) : undefined;
  const counts = shelfCounts(models ?? []);
  if (route.item)
    return (
      <ModelDetails
        name={route.item}
        models={models}
        experiments={experiments}
        uses={records ? (records.get(route.item) ?? []) : undefined}
        onShelf={onShelf}
      />
    );
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-auto flex max-w-full flex-wrap gap-1 rounded-md border border-line bg-surface p-1">
          {(["models", "shelf"] as const).map((section) => {
            const Icon = section === "models" ? Layers3 : LibraryBig;
            return (
              <button
                type="button"
                key={section}
                aria-pressed={route.section === section}
                className="flex min-h-10 cursor-pointer items-center gap-1.5 rounded-md px-2 text-body pointer-coarse:min-h-[44px] hover:bg-hover aria-pressed:bg-selected aria-pressed:font-semibold aria-pressed:text-selected-ink"
                data-model-mode={section}
                onClick={() => go({ screen: "library", section })}
              >
                <Icon className="size-4" aria-hidden />
                {t(section === "models" ? "library.models.used" : "shelf.section.title")}
                <span>{section === "models" ? records?.size : models?.length}</span>
              </button>
            );
          })}
        </div>
        <input
          type="search"
          className={field + " w-52"}
          value={found.query}
          aria-label={t("library.models.name")}
          placeholder={t("library.models.name")}
          onChange={(e) => set({ ...found, query: e.target.value })}
        />
        {onShelf && models && (
          <select
            className={field}
            aria-label={t("library.models.state")}
            value={found.state}
            onChange={(e) => set({ ...found, state: e.target.value })}
          >
            <option value="">{t("library.models.allStates")}</option>
            {SHELF_STATES.map((state) => (
              <option key={state} value={state}>
                {t(`shelf.count.${state}`, { count: counts[state] })}
              </option>
            ))}
          </select>
        )}
      </div>
      {onShelf
        ? models && (
            <>
              <Catalog
                models={models.filter((m) => !found.state || m.state === found.state)}
                query={query}
                task={task}
              />
              <details className="text-small">
                <summary className="cursor-pointer py-2 text-action">
                  {t("library.models.add")}
                </summary>
                <p className="m-0 mt-1 leading-relaxed">{t("shelf.section.howToAdd")}</p>
              </details>
            </>
          )
        : records && <Recorded records={records} query={query} />}
    </>
  );
}
