// A compact view of the exact layers that changed, and a browsable hierarchy for
// model inspection. A change of settings alone is not a change of architecture.
import { useState, type ReactNode } from "react";
import { FileCode2, Layers3, ArrowRight, ChevronRight } from "lucide-react";
import type { ObjectSet, TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { has, t } from "@/i18n";
import { editName, programWhere, type Edit, type Program } from "@/lib/program";
import { errorText } from "@/lib/errorText";
import {
  type Structure,
  layerCalls,
  programChanges,
  layerShape,
  containsModule,
  moduleOutputs,
  outputSizes,
  structureDiff,
} from "@/lib/network";
import { measuredShape, type RecordedStructure } from "@/lib/modelRead";
import { ModelHeader, ModelMap } from "./ModelRead";
import { openPapers } from "@/lib/papers";
import { currentEntry, go, openModule } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { Insertion } from "./LayerChange";
import { LayerDiagram, LinearDiagram } from "./LayerDiagram";

const styles = {
  removed: "border-failed/60 bg-failed/5 text-failed",
  added: "border-annotated/50 bg-added text-annotated-ink",
  same: "border-line bg-sheet",
  mixed: "border-processing bg-draft",
  changed: "border-processing bg-draft",
  unknown: "border-line bg-sheet",
};
const signs = { removed: "−", added: "+", changed: "Δ", mixed: "Δ", same: "", unknown: "" };

/** One visible badge for a single change, however many layers stayed the same. */
function NetworkCounts({ data, compact }: { data: Structure; compact?: boolean }) {
  const diff = structureDiff(data);
  return (
    <div
      data-network=""
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small tabular-nums"
    >
      <Layers3 className="size-4 text-muted-foreground" aria-hidden />
      {data.base !== null && (
        <>
          {diff.previous} <ArrowRight className="size-3" aria-hidden />
        </>
      )}
      <b>{t("net.count", { count: diff.total })}</b>
      {data.base !== null && diff.changes === 0 && (
        <span className="text-muted-foreground">{t("net.same")}</span>
      )}
      {compact ? null : diff.disjoint ? (
        <span className="text-muted-foreground">{t("net.disjoint")}</span>
      ) : (
        (["removed", "changed", "added"] as const).map((state) => {
          const rows = diff[state];
          if (!rows.length) return null;
          const one = rows.length === 1 ? rows[0] : null;
          return (
            <span
              key={state}
              className={`flex min-w-0 flex-wrap items-center gap-x-1 rounded border px-1.5 py-0.5 text-xs ${styles[state]}`}
            >
              <b>
                {signs[state]}{" "}
                {one ? one.path.split(".").at(-1) : t("net.count", { count: rows.length })}
              </b>
              {one && (
                <span>
                  {one.kind} · {t("net.weights", { count: one.params.toLocaleString() })}
                </span>
              )}
            </span>
          );
        })
      )}
    </div>
  );
}

export function NetworkSummary({
  experimentId,
  trial,
  proposed,
}: {
  experimentId: string;
  trial: number;
  proposed?: string[];
}) {
  const found = useApi<ObjectSet<Structure>>(
    `/v1/experiments/${experimentId}/objects/figure?name=trial_structure&trial=${trial}`,
  );
  const data = found.previous ? null : found.data?.items[0];
  if (found.error) return <span className="text-failed">{errorText(found.error)}</span>;
  if (!data) return <span aria-busy="true">…</span>;
  if (data.missing)
    return <span className="text-xs text-muted-foreground">{t(`missing.${data.missing}`)}</span>;
  const matches = proposed ? data.layers.filter((l) => proposed.includes(l.path)) : [];
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {proposed && <b className="text-xs">{t("review.measuredNetwork", { trial })}</b>}
      <NetworkCounts data={data} compact={matches.length > 0} />
      <Button
        variant="link"
        className="text-xs"
        onClick={() =>
          go({
            screen: "objects",
            experimentId,
            type: "figure",
            where: { name: "trial_structure", trial },
            id: null,
            title: "",
          })
        }
      >
        {t("net.open")} <ChevronRight className="size-3" aria-hidden />
      </Button>
      {matches.map((layer) => (
        <Button
          key={layer.path}
          variant="link"
          data-measured-module={layer.path}
          className="flex max-w-full flex-wrap justify-start text-left text-xs whitespace-normal [overflow-wrap:anywhere]"
          onClick={() =>
            go({
              screen: "objects",
              experimentId,
              id: null,
              type: "figure",
              where: { name: "trial_structure", trial, module: layer.path },
              title: layer.path,
            })
          }
        >
          {layer.path} · {layer.kind}{" "}
          {layer.out?.length ? t("review.measuredShape", { out: layer.out.join(" × ") }) : ""} ·{" "}
          {t("net.weights", { count: layer.params.toLocaleString() })}
          <ChevronRight className="size-3" aria-hidden />
        </Button>
      ))}
    </div>
  );
}

function ProgramSettings({
  data,
  program,
  experimentId,
}: {
  data: Structure;
  program?: Program;
  experimentId: string;
}) {
  const settings = program ? programChanges(program).settings : [];
  const select = (edit?: Edit) =>
    go({
      screen: "objects",
      experimentId,
      type: "figure",
      id: null,
      title: edit ? editName(edit) : "",
      where:
        program && edit
          ? programWhere(program, edit)
          : { name: "trial_program", trial: data.trial },
    });
  const fields = settings.length > 0 && (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))] gap-x-4">
      {settings.map((edit) => {
        const label = has(`net.setting.${edit.field}`)
          ? t(`net.setting.${edit.field}`)
          : edit.field;
        return (
          <button
            key={edit.id}
            type="button"
            data-edit-field={edit.field}
            title={editName(edit)}
            onClick={() => select(edit)}
            className="flex min-h-11 min-w-0 cursor-pointer flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-line py-1.5 text-left text-small hover:bg-hover"
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {edit.kind === "group" && <b>{edit.target} · </b>}
              {label}
            </span>
            <span className="inline-flex min-w-0 items-center gap-1.5 tabular-nums [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">
                {edit.before == null ? t("edit.none") : String(edit.before)}
              </span>
              <ArrowRight className="size-3 shrink-0" aria-hidden />
              <b className="text-action">
                {edit.after == null ? t("edit.none") : String(edit.after)}
              </b>
            </span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-small"
      data-settings=""
    >
      {settings.length > 2 ? (
        <details className="open:basis-full">
          <summary className="cursor-pointer py-2 text-action">
            {t("net.settings")} ({settings.length})
          </summary>
          {fields}
        </details>
      ) : (
        settings.length > 0 && <b>{t("net.settings")}</b>
      )}
      <Button
        variant="link"
        size="small"
        className="min-h-10"
        data-program=""
        onClick={() => select()}
      >
        <FileCode2 aria-hidden className="size-4" />
        {t(data.about?.base != null ? "figure.trial_program" : "path.programFirst")}
      </Button>
      {settings.length <= 2 && <div className="min-w-0 basis-full empty:hidden">{fields}</div>}
    </div>
  );
}

export function NetworkView({
  data,
  experimentId,
  example,
  archived,
}: {
  data: RecordedStructure;
  experimentId: string;
  example?: ReactNode;
  archived?: boolean;
}) {
  const diff = structureDiff(data);
  const parent = data.module;
  const split = parent?.split(".") ?? [];
  const select = (module?: string, adjacent = false) =>
    openModule(experimentId, data.trial, module, adjacent);
  const changed = [...diff.added, ...diff.changed, ...diff.removed];
  const single = data.layers.length + data.gone.length === 1;
  const [bars, showBars] = useState(false);
  const root = useApi<ObjectSet<Structure>>(
    parent && !archived
      ? `/v1/experiments/${experimentId}/objects/figure?name=trial_structure&trial=${data.trial}`
      : null,
    300_000,
  );
  const whole = parent ? (root.previous ? undefined : root.data?.items[0]) : data;
  const paths = useApi<ObjectSet<TrialPath>>(
    !parent && !archived ? `/v1/experiments/${experimentId}/objects/trial_path` : null,
    300_000,
  );
  const path = paths.previous ? undefined : paths.data?.items.find((p) => p.trial === data.trial);
  const last = currentEntry()?.lastModule;
  const recent: string | undefined =
    last?.trial === data.trial &&
    last.experimentId === experimentId &&
    (!parent || (parent !== last.path && containsModule(parent, last.path)))
      ? last.path
      : undefined;
  const { groups: shapes, layers: source, trial: owner, removed } = moduleOutputs(data, whole);
  const term = single ? source[0].kind : split.at(-1);
  const sizes = shapes.length > 0 && shapes.length <= 8;
  const scale = sizes ? outputSizes(shapes) : [];
  const code = useApi<ObjectSet<Program>>(
    !archived && data.about?.base != null
      ? `/v1/experiments/${experimentId}/objects/figure?name=trial_program&trial=${data.trial}`
      : null,
    300_000,
  );
  const program = code.previous ? undefined : code.data?.items[0];
  const fixed = program && programChanges(program).fixed;
  const calls = parent && single && !removed && program ? layerCalls(program, source[0]) : [];
  const insertion = program?.edits?.find(
    (edit) => edit.network?.inserted != null && edit.network.after.length <= 4,
  )?.network;
  const error = root.error ?? code.error ?? paths.error;
  const compactChange = !diff.disjoint && changed.length > 0 && changed.length <= 8;
  const replaced = whole && !whole.missing ? structureDiff(whole).disjoint : undefined;
  const independent = replaced ?? (removed || diff.disjoint);
  const changes = compactChange && !independent && (
    <div className="flex min-w-0 flex-col gap-2" data-layer-diff="">
      {changed.map((item) => {
        const key = data.gone.includes(item)
          ? "removed"
          : item.change === "added"
            ? "added"
            : "changed";
        const fields = (
          <>
            <span className={`rounded border px-1.5 py-0.5 text-xs ${styles[key]}`}>
              {t(`net.${key}`)}
            </span>
            <b className="[overflow-wrap:anywhere]">{item.path}</b>
            {item.previous && (
              <>
                <span className="text-muted-foreground">{layerShape(item.previous)}</span>
                <ArrowRight className="size-4" aria-hidden />
              </>
            )}
            <span className="font-semibold">{item.kind}</span>
            <span>{measuredShape(item)}</span>
            <span>{t("net.weights", { count: item.params.toLocaleString() })}</span>
          </>
        );
        return (
          <div key={item.path} className="flex min-w-0 flex-col gap-1 text-small">
            {parent === item.path ? (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">{fields}</div>
            ) : (
              <button
                type="button"
                className="flex min-h-11 cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-sm px-1 text-left hover:bg-hover"
                onClick={() => select(item.path)}
              >
                {fields}
                <ChevronRight className="ml-auto size-4 text-action" aria-hidden />
              </button>
            )}
            <LinearDiagram layer={item} detail />
          </div>
        );
      })}
    </div>
  );
  return (
    <section data-modules="" className="@container flex min-w-0 flex-col gap-2.5">
      {error && (
        <p role="alert" className="m-0 text-failed">
          {errorText(error)}
        </p>
      )}
      {!parent && (
        <>
          <ModelHeader data={data} path={path} />
          <div
            className={
              example && !diff.disjoint
                ? "grid min-w-0 items-start gap-4 @min-[49rem]:grid-cols-[1.2fr_1fr]"
                : "flex min-w-0 flex-col gap-3"
            }
          >
            <div className="flex w-full min-w-0 flex-col gap-2">
              <ModelMap data={data} select={select} recent={recent} fixed={fixed} />
              {insertion?.inserted != null && (
                <div className="flex min-w-0 flex-col gap-2 text-small">
                  <b>{t("modelRead.declared")}</b>
                  <Insertion network={insertion} at={insertion.inserted} executed />
                </div>
              )}
              {changes && (
                <details>
                  <summary className="cursor-pointer py-2 text-small text-action">
                    {t("modelRead.details")}
                  </summary>
                  {changes}
                </details>
              )}
            </div>
            {example && <div className="flex w-full min-w-0 max-w-2xl flex-col">{example}</div>}
          </div>
          {!archived && (
            <ProgramSettings data={data} experimentId={experimentId} program={program} />
          )}
        </>
      )}
      {recent && (
        <Button
          variant="link"
          size="small"
          data-reopen-module=""
          className="max-w-full self-start break-all whitespace-normal"
          onClick={() => select(recent)}
        >
          {t("desk.lastModule", { path: recent })}
        </Button>
      )}
      {parent && (
        <nav className="flex flex-wrap items-center gap-2 text-small" aria-label={t("net.open")}>
          <Button variant="link" className="min-h-10" data-model-root="" onClick={() => select()}>
            {t("desk.allModel")}
          </Button>
          {removed && (
            <b
              className={`rounded border px-1.5 py-0.5 ${independent ? styles.unknown : styles.removed}`}
              data-removed-from={owner}
            >
              {replaced === false
                ? t("net.removedFrom", { from: owner, to: data.trial })
                : t("modelRead.old", { n: owner })}
            </b>
          )}
          {split.map((part, i) =>
            i === split.length - 1 ? (
              <b key={i} aria-current="page" className="min-w-0 [overflow-wrap:anywhere]">
                › {part}
              </b>
            ) : (
              <Button
                className="min-h-10 max-w-full whitespace-normal [overflow-wrap:anywhere]"
                variant="link"
                key={i}
                onClick={() => select(split.slice(0, i + 1).join("."))}
              >
                › {part}
              </Button>
            ),
          )}
          <span className="text-muted-foreground">
            {t("net.count", { count: data.layers.length || data.gone.length })}
          </span>
          {term && term.length <= 160 && !/^\d+$/.test(term) && (
            <Button
              variant="link"
              size="small"
              data-module-search=""
              onClick={() => openPapers(experimentId, { q: term })}
            >
              {t("desk.findTerm", { term })}
            </Button>
          )}
        </nav>
      )}
      {parent && data.about?.aim && (
        <p
          className="m-0 text-small text-muted-foreground [overflow-wrap:anywhere]"
          data-model-aim=""
        >
          <b className="mr-2 text-ink">{t("desk.trialAim", { n: data.trial })}</b>
          {data.about.aim}
        </p>
      )}
      {parent && whole && !whole.missing && (
        <details>
          <summary className="cursor-pointer py-1 text-small text-action">
            {t("modelRead.location")}
          </summary>
          <ModelMap data={whole} select={select} focus={parent} fixed={fixed} />
        </details>
      )}
      {parent && !single && !sizes && (
        <ModelMap
          data={data}
          select={select}
          recent={recent}
          fixed={fixed}
          independent={independent}
        />
      )}
      {parent && changes}
      {parent && single && !changes && (
        <div data-layer-readout="" className="flex min-w-0 flex-col gap-2">
          <b className="text-small [overflow-wrap:anywhere]">
            #{source[0].position} · {source[0].kind} · {measuredShape(source[0])} ·{" "}
            {t("net.weights", { count: source[0].params.toLocaleString() })}
          </b>
          <LinearDiagram layer={source[0]} />
        </div>
      )}
      {sizes && (
        <div data-outputs="" className="flex flex-col gap-1.5">
          <b className="text-small">{t("desk.byOutput", { n: owner })}</b>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
            {shapes.map(({ shape, layers: members }, i) => (
              <div
                key={members[0].path}
                className="min-w-0 rounded border border-line bg-surface p-2"
              >
                {scale.length > 0 && (
                  <div
                    className="mx-auto mb-1.5 flex size-14 items-center justify-center"
                    aria-hidden
                  >
                    {scale[i] && (
                      <span
                        data-output-size=""
                        className="block border border-action bg-selected"
                        style={{
                          width: scale[i].width * 100 + "%",
                          height: scale[i].height * 100 + "%",
                        }}
                      />
                    )}
                  </div>
                )}
                <div className="mb-1.5 text-center text-small font-semibold tabular-nums [overflow-wrap:anywhere]">
                  {shape === "—" ? t("desk.noShape") : shape}
                </div>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-1">
                  {members.map((l) => (
                    <button
                      type="button"
                      key={l.path}
                      data-open-layer={l.position}
                      title={l.path + " · " + l.kind}
                      data-recent={l.path === recent || undefined}
                      onClick={() => select(l.path, single)}
                      aria-current={l.path === parent ? "location" : undefined}
                      className={`flex min-h-11 min-w-0 cursor-pointer items-center gap-2 rounded border px-1.5 py-1 text-small tabular-nums hover:border-action data-[recent]:ring-2 data-[recent]:ring-action aria-[current=location]:bg-selected aria-[current=location]:ring-2 aria-[current=location]:ring-action ${styles[independent ? "unknown" : removed ? "removed" : (l.change ?? "unknown")]}`}
                    >
                      <b>#{l.position}</b>
                      <span className="truncate">{l.kind}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">
            {scale.length > 0 && t("desk.scales") + " "}
            {t("desk.noEdges")}
          </span>
        </div>
      )}
      {calls.map(({ method, line, rows }, index) => (
        <div className="min-w-0" data-call-line={line} key={index}>
          <div className="mb-1 flex flex-wrap items-baseline gap-2 text-small">
            <b>{t("net.callSite")}</b>
            <code>{method}</code>
            <span className="text-muted-foreground">{t("edit.line", { n: line })}</span>
          </div>
          <pre className="m-0 rounded border border-line bg-sheet py-1 text-small whitespace-pre-wrap [overflow-wrap:anywhere]">
            {rows.map((row) => (
              <span
                key={row.line}
                className={
                  "block px-2 " +
                  (row.line === line ? "bg-selected font-semibold text-selected-ink" : "")
                }
              >
                <span
                  aria-hidden
                  className="mr-1 inline-block min-w-7 text-right text-muted-foreground select-none"
                >
                  {row.line}
                </span>{" "}
                {row.text}
              </span>
            ))}
          </pre>
        </div>
      ))}
      {!single && (
        <details
          key={parent ?? ""}
          data-all-layers=""
          onToggle={(event) => showBars(event.currentTarget.open)}
        >
          <summary className="cursor-pointer text-small text-action">
            {t("desk.seeEveryLayer")}
          </summary>
          {bars && (
            <LayerDiagram
              key={`${data.trial}:${parent ?? ""}`}
              data={data}
              select={select}
              separate={independent}
            />
          )}
        </details>
      )}
    </section>
  );
}
