// A module is a place to inspect, not a node with assumed connections.
import { ChevronRight, LockKeyhole } from "lucide-react";
import type { TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { trainingGroups } from "@/lib/cards";
import { accountFor } from "@/lib/experimentReading";
import { go } from "@/lib/route";
import { atReport, type Desk } from "@/lib/workspace";
import {
  fixedByCode,
  inputSize,
  measuredShape,
  modelSections,
  partChanges,
  partName,
  type ModelPart,
  type RecordedStructure,
} from "@/lib/modelRead";
import { containsModule, layerSpan, structureDiff, type Structure } from "@/lib/network";

const changes = ["added", "changed", "removed"] as const;
const colors = {
  added: "text-annotated-ink",
  changed: "text-processing",
  removed: "text-failed",
};

/** Keep the author's grouping at the report being read. A method can cover
 * several modules, so its words belong to the trial, not an inferred layer. */
export function ModelExplanation({ desk }: { desk: Desk }) {
  const account = accountFor(desk);
  const parts = account?.reading?.method.filter((part) => part.area === "structure");
  if (!account || !parts?.length) return null;
  return (
    <section
      data-model-explanation={account.number}
      className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-small"
    >
      <div className="min-w-0 flex-1 basis-72 leading-relaxed [overflow-wrap:anywhere]">
        {parts.map((part, i) =>
          parts.length === 1 ? (
            <p key={i} className="m-0">
              <b className="mr-2">{part.title}</b>
              {part.detail}
            </p>
          ) : (
            <details key={i}>
              <summary className="cursor-pointer py-2 font-semibold marker:text-action">
                {part.title}
              </summary>
              {part.detail}
            </details>
          ),
        )}
      </div>
      <Button
        variant="link"
        size="small"
        className="min-h-10"
        onClick={() => go(atReport(desk.route.experimentId, "report", account.number))}
      >
        {t("synthesis.source", { n: account.number })}
      </Button>
    </section>
  );
}

/** What was observed, what the program reported and what was put in the
 * optimizer are distinct. None tells how many weights were actually updated. */
export function ModelHeader({ data, path }: { data: RecordedStructure; path?: TrialPath }) {
  const diff = structureDiff(data);
  const size = inputSize(data.about?.input_size);
  const delta = data.base_params == null ? null : data.params - data.base_params;
  const run = path?.measured;
  const groups = trainingGroups(run ?? null);
  return (
    <header className="flex min-w-0 flex-col gap-1.5 text-small tabular-nums">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
        <b className="text-heading [overflow-wrap:anywhere]">
          {data.about?.backbone ?? t("net.currentModel", { n: data.trial })}
        </b>
        {size && <span data-model-input="">{t("modelRead.input", { size })}</span>}
        {path && <span>{t(`task.${path.task}`)}</span>}
        <span className="ml-auto text-muted-foreground">
          {delta
            ? t("net.paramsDelta", {
                total: data.params.toLocaleString(),
                delta: (delta > 0 ? "+" : "") + delta.toLocaleString(),
              })
            : t("net.weights", { count: data.params.toLocaleString() })}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" data-model-difference="">
        <b>
          {data.base != null
            ? t("desk.fromTrial", { from: data.base, to: data.trial })
            : t("trial.number", { number: data.trial })}
        </b>
        {data.base != null && diff.previous !== diff.total
          ? t("net.both", { a: diff.previous, b: diff.total })
          : t("net.count", { count: diff.total })}
        {data.base == null ? (
          data.about?.base != null && <span>{t("net.first")}</span>
        ) : diff.disjoint ? (
          <span>{t("modelRead.noMatch")}</span>
        ) : !diff.changes ? (
          <span>{t("net.same")}</span>
        ) : (
          <>
            {diff.same.length > 0 && (
              <span>{t("modelRead.kept", { count: diff.same.length })}</span>
            )}
            {changes.map(
              (kind) =>
                diff[kind].length > 0 && (
                  <b key={kind} className={colors[kind]}>
                    {t(`modelRead.${kind}`, { count: diff[kind].length })}
                  </b>
                ),
            )}
          </>
        )}
      </div>
      {run?.untrained ? (
        <span className="text-muted-foreground">{t("desk.untrained")}</span>
      ) : (
        path && (
          <details data-model-training="">
            <summary className="cursor-pointer py-1 marker:text-action">
              <span className="mr-3 text-muted-foreground">{t("path.initialParams")}</span>
              {groups.length
                ? groups.map((g, i) => (
                    <span
                      className="mr-3 inline-flex max-w-full flex-wrap items-baseline gap-x-1.5 [overflow-wrap:anywhere]"
                      key={i}
                    >
                      {g.name} <b>{g.params.toLocaleString()}</b>
                    </span>
                  ))
                : t("desk.nMissing")}
            </summary>
            <p className="my-1 text-small text-muted-foreground">
              {run && <b className="mr-2">{t("learn.seed", { seed: run.seed })}</b>}
              {t("path.groupHelp")}
            </p>
          </details>
        )
      )}
    </header>
  );
}

interface MapProps {
  data: Structure;
  select: (path: string) => void;
  recent?: string;
  focus?: string;
  fixed?: Set<string>;
  independent?: boolean;
}

function ChangeLabel({ part }: { part: ModelPart }) {
  if (part.state === "same" || part.state === "unknown") return null;
  if (part.state !== "mixed") return <b className={colors[part.state]}>{t(`net.${part.state}`)}</b>;
  const counts = partChanges(part);
  return changes.map(
    (kind) =>
      counts[kind] > 0 && (
        <b key={kind} className={colors[kind]}>
          {t(`modelRead.${kind}`, { count: counts[kind] })}
        </b>
      ),
  );
}

export function ModelMap({ data, select, recent, focus, fixed, independent }: MapProps) {
  const sides = modelSections(data, independent);
  const separate = sides.length > 1;
  const max = Math.max(1, ...sides.flatMap((s) => s.rows.map((r) => Math.max(r.before, r.after))));
  return (
    <section data-model-map="" className="flex min-w-0 flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-small">
        <b>{t("net.modules")}</b>
        {data.base != null && !separate && !independent && (
          <span className="text-xs text-muted-foreground">{t("net.key")}</span>
        )}
      </div>
      <div
        data-bands={!separate ? "" : undefined}
        data-model-parts={separate ? "" : undefined}
        className={separate ? "grid min-w-0 gap-3 @min-[38rem]:grid-cols-2" : "min-w-0"}
      >
        {sides.map(({ trial, rows, name, old, count }) => {
          const partRow = (part: ModelPart) => {
            const active = containsModule(part.path, focus);
            const frozen =
              !old && data.layers.length > 0 && part.after > 0 && fixedByCode(part.path, fixed);
            const label = partName(part);
            const layer = part.layers.length === 1 ? part.layers[0] : undefined;
            const changed = !separate && part.state !== "same" && part.state !== "unknown";
            const span = layerSpan(part.layers);
            return (
              <button
                type="button"
                key={part.path}
                data-module={part.path}
                data-recent={(!focus && containsModule(part.path, recent)) || undefined}
                aria-current={active ? "location" : undefined}
                title={part.path}
                onClick={() => select(part.path)}
                className={`grid min-h-12 w-full min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_minmax(4.75rem,23%)_1rem] items-center gap-x-2 rounded-sm px-2.5 py-1.5 text-left text-small hover:bg-hover focus-visible:outline-action focus-visible:-outline-offset-2 aria-[current=location]:bg-selected aria-[current=location]:ring-2 aria-[current=location]:ring-inset aria-[current=location]:ring-action data-[recent]:ring-2 data-[recent]:ring-inset data-[recent]:ring-action ${changed ? "bg-selected/50" : ""}`}
              >
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 [overflow-wrap:anywhere]">
                  <b>{label}</b>
                  <ChangeLabel part={part} />
                  {frozen && (
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                      <LockKeyhole aria-hidden className="size-3" />
                      {t("net.fixed")}
                    </span>
                  )}
                  <span className="flex min-w-0 basis-full flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                    {span && <span className="tabular-nums">{span}</span>}
                    {part.name !== label && !/^\d+$/.test(part.name) && <span>{part.name}</span>}
                    {layer && layer.kind !== label && <span>{layer.kind}</span>}
                    {layer && <span className="tabular-nums">{measuredShape(layer)}</span>}
                    {layer?.declaration && (
                      <span className="tabular-nums">
                        {t("net.layerCode")} {layer.declaration.inputs} →{" "}
                        {layer.declaration.outputs}
                      </span>
                    )}
                  </span>
                </span>
                <span className="flex min-w-0 flex-col gap-1 text-right tabular-nums">
                  <span>
                    {part.before && part.after && part.before !== part.after
                      ? t("net.both", { a: part.before, b: part.after })
                      : t("net.count", { count: part.after || part.before })}
                  </span>
                  <span className="block h-1 rounded bg-track" aria-hidden>
                    <span
                      data-module-size=""
                      className={`block h-full rounded ${changed ? "bg-action" : "bg-[var(--chart-1)]/60"}`}
                      style={{ width: (100 * (part.after || part.before)) / max + "%" }}
                    />
                  </span>
                </span>
                <ChevronRight className="size-4 text-action" aria-hidden />
              </button>
            );
          };
          return (
            <div
              data-module-trial={trial}
              key={trial}
              className="flex min-w-0 flex-col divide-y divide-line rounded-md border border-line"
            >
              {separate && (
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1 bg-sheet px-2.5 py-2 text-small">
                  <b>{t("trial.number", { number: trial })}</b>
                  <span className="[overflow-wrap:anywhere]">{name}</span>
                  <span className="ml-auto shrink-0">{t("net.count", { count })}</span>
                </div>
              )}
              {rows.slice(0, 8).map(partRow)}
              {rows.length > 8 && (
                <details>
                  <summary className="cursor-pointer px-3 py-3 text-small text-action">
                    {t("modelRead.more", { count: rows.length - 8 })}
                  </summary>
                  <div className="divide-y divide-line">{rows.slice(8).map(partRow)}</div>
                </details>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
