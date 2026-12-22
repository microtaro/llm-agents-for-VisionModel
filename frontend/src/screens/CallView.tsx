import { PaperText } from "./Papers";
import type { Paper } from "@/api/types";
// The values actually returned at the time. Only the immutable snapshot supplies original photos.
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { BookOpen, ChartColumn, Images, FileText } from "lucide-react";
import type { AgentCall, Estimate, ExperimentStatus, ObjectSet, Thought } from "@/api/types";
import { t, when, currentLang } from "@/i18n";
import { archiveRoute, callName, initialCall, recordedComparison, recordedData } from "@/lib/calls";
import { errorText } from "@/lib/errorText";
import { useTaskAxes } from "@/lib/figures";
import { go } from "@/lib/route";
import { textOf } from "@/lib/values";
import { useApi } from "@/lib/useApi";
import { calledName } from "@/lib/library";
import { metricName } from "./TrialComparison";
import { FigureView } from "./FigureView";
import { ThoughtList } from "./Thoughts";
import { Conditions } from "./Conditions";
import { Distribution } from "./ImageChanges";
import { PlanVersions } from "./PlanVersions";
import type { Plan, TrialCard, TrialPath, ShelfModel } from "@/api/types";
import { RunValues, type RunValue } from "./RunValues";
import { Rows } from "@/components/Rows";
import { CardList } from "./TrialCards";
import type { Changes } from "@/lib/imageChanges";
import {
  ComparisonView,
  DataFactsView,
  EstimateView,
  FactView,
  MeasureView,
  ShelfTable,
  StatusView,
} from "./ResultViews";

function Sheet({ experimentId, id, index }: { experimentId: string; id: number; index: number }) {
  const [failed, setFailed] = useState(false);
  return failed ? (
    <span className="text-failed">{t("archive.noSheet")}</span>
  ) : (
    <img
      className="h-auto max-w-full self-start rounded border border-line"
      alt={t("archive.sheet")}
      onError={() => setFailed(true)}
      src={`/v1/experiments/${experimentId}/calls/${id}/sheets/${index}`}
    />
  );
}

// A reader for today's schema can fail on a historical payload. The original
// response and the conversation must still be usable in that case.
class ArchivedDrawing extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="alert" className="m-0 text-small text-failed">
        {t("archive.unrendered")}
      </p>
    ) : (
      this.props.children
    );
  }
}

// Never use the live path here. A later trial may have cited the same result.
function SavedPath({ path }: { path: TrialPath }) {
  const label = (n: number) => t("trial.number", { number: n });
  const refs = (trials: number[] | undefined) =>
    trials ? trials.map(label).join(t("text.list")) || t("plan.none") : t("path.unknown");
  return (
    <section
      data-saved-path={path.trial}
      className="flex min-w-0 flex-col gap-1.5 rounded border border-line bg-surface p-2 text-small"
    >
      <div className="flex flex-wrap items-center gap-2">
        {path.card.base != null && (
          <span>
            {t("summary.base")} {label(path.card.base)} →
          </span>
        )}
        <b className="rounded bg-selected px-2 py-0.5">{label(path.trial)}</b>
        <b>{path.model}</b>
        <span className="ml-auto tabular-nums">
          {metricName(path.metric)} {path.card.mean?.toFixed(4) ?? t("path.noScore")}
        </span>
        <span>{t("path.run", { scored: path.card.scored, runs: path.card.runs })}</span>
      </div>
      <Rows
        rows={[
          [t("archive.then"), refs(path.sources?.map((s) => s.trial))],
          [t("archive.later"), refs(path.latest?.trials)],
        ]}
      />
      <Conditions
        checks={path.checks}
        metric={path.metric}
        base={path.card.base}
        trial={path.trial}
      />
      {path.proposal && (
        <details>
          <summary className="cursor-pointer text-action">{path.proposal.title}</summary>
          <p className="m-0">{path.proposal.reason}</p>
        </details>
      )}
    </section>
  );
}

function Content({ experimentId, call }: { experimentId: string; call: AgentCall }) {
  const data = recordedData(call);
  const one = data?.items?.[0];
  const figure = data?.figure ?? (data?.type === "figure" ? one : undefined);
  if (call.missing || !call.given) return <p className="text-failed">{t("archive.lost")}</p>;
  const compared =
    one && data?.type === "trial_compare" ? recordedComparison(one, call.arguments) : null;
  const replay =
    data?.type === "agent_call" && one && "given" in one ? (one as unknown as AgentCall) : null;
  const sheet = data?.sheet ?? replay?.given?.data?.sheet;
  const hasImages = Array.isArray(figure?.images) && figure.images.length > 0;
  const chart = figure && <FigureView experimentId={experimentId} archived figure={figure} />;
  return (
    <div
      className="flex min-w-0 flex-col gap-2 rounded border border-line bg-sheet p-3 [overflow-wrap:anywhere]"
      data-saved={call.id}
    >
      <header className="flex flex-wrap items-center gap-2 text-small">
        <b>
          {t("archive.heading")} #{call.id}
        </b>
        <time>{when(call.at)}</time>
        {(hasImages || call.sheets > 0) && (
          <span className="rounded bg-draft px-1.5 py-1 text-xs">
            {t(call.sheets ? "archive.sheet" : "archive.noPixels")}
          </span>
        )}
      </header>
      {typeof call.arguments.question === "string" && (
        <p className="m-0 text-small [overflow-wrap:anywhere]">{call.arguments.question}</p>
      )}
      {replay && <span className="text-small">{t("archive.fromCall", { id: replay.id })}</span>}
      {replay && Array.isArray(one?.missing_sheets) && (
        <span className="text-failed">{t("archive.partial")}</span>
      )}
      <ArchivedDrawing>
        {data?.type === "paper" &&
          data.items?.map((r, i) => <PaperText key={i} item={r as unknown as Paper} />)}
        {one &&
          data?.type === "trial_path" &&
          (data.items as unknown as TrialPath[]).map((path) => (
            <SavedPath key={path.trial} path={path} />
          ))}
        {one && data?.type === "trial_card" && (
          <CardList cards={data.items as unknown as TrialCard[]} />
        )}
        {one && data?.type === "shelf_model" && (
          <ShelfTable models={data.items as unknown as ShelfModel[]} />
        )}
        {one && (data?.type === "run" || data?.type === "run_evaluation") && (
          <RunValues items={data.items as unknown as RunValue[]} />
        )}
        {one && data?.type === "settings" && (
          <Rows
            rows={(data.items ?? []).map((row) => [
              (row.screen as Record<string, string> | undefined)?.[currentLang()] ??
                textOf(row.key),
              typeof row.value === "boolean" ? String(row.value) : textOf(row.value) || "—",
            ])}
          />
        )}
        {one &&
          data?.type === "experiment" &&
          data.items?.map((item) => (
            <div key={textOf(item.id)} className="flex flex-col gap-1 text-small">
              <b>{calledName({ number: Number(item.number), name: textOf(item.name) })}</b>
              <span>{textOf((item.plan as Record<string, unknown>)?.goal)}</span>
              <span className="text-xs text-muted-foreground">
                {t("snapshot.title", { id: textOf(item.snapshot_id) })}
              </span>
            </div>
          ))}
        {one &&
          data?.type === "proposal" &&
          data.items?.map((box) => (
            <div key={textOf(box.id)} className="flex flex-wrap items-baseline gap-2 text-small">
              <span className="rounded bg-surface px-2 text-xs">
                {t(`work.box.state.${textOf(box.state)}`)}
              </span>
              <b>{textOf(box.title)}</b>
              {typeof box.reason === "string" && <span className="basis-full">{box.reason}</span>}
              {typeof box.decline_reason === "string" && <span>{box.decline_reason}</span>}
            </div>
          ))}
        {one && data?.type === "plan" && <PlanVersions plans={data.items as unknown as Plan[]} />}
        {one && data?.type === "trial_changes" && !!one.counts && (
          <Distribution data={one as unknown as Changes} />
        )}
        {one && data?.type === "trial_changes" && typeof one.missing === "string" && (
          <span>{t(`missing.${one.missing}`)}</span>
        )}
        {call.sheets > 0 ? (
          <>
            {Array.from({ length: call.sheets }, (_, index) => (
              <Sheet key={index} experimentId={experimentId} id={call.id} index={index} />
            ))}
            {sheet && (
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-small">
                {sheet.map((cell) => (
                  <span key={cell.number}>
                    <b>{cell.number} </b>
                    {cell.trial
                      ? t("trial.number", { number: cell.trial })
                      : t(cell.role === "truth" ? "change.truth" : "change.photo")}
                  </span>
                ))}
              </div>
            )}
            {chart && (
              <details>
                <summary className="cursor-pointer text-small text-action">
                  {t("archive.render")}
                </summary>
                {chart}
              </details>
            )}
          </>
        ) : (
          chart
        )}
        {one &&
          data?.type === "trial_compare" &&
          (compared ? (
            <ComparisonView comparison={compared} />
          ) : (
            <span className="text-small">{t("archive.unrendered")}</span>
          ))}
        {one && data?.type === "thought" && (
          <ThoughtList thoughts={data.items as unknown as Thought[]} />
        )}
        {one && data?.type === "scoring_state" && <MeasureView measure={one} />}
        {one && data?.type === "experiment_now" && !!one.status && (
          <StatusView status={one.status as ExperimentStatus} />
        )}
        {one && data?.type === "experiment_status" && (
          <StatusView status={one as unknown as ExperimentStatus} />
        )}
        {one && data?.type === "trial_facts" && <FactView fact={one} />}
        {one && data?.type === "estimate" && <EstimateView estimate={one as unknown as Estimate} />}
        {one && data?.type === "data_facts" && <DataFactsView data={one} />}
        {data?.type === "trial" &&
          data.items?.map((item) => (
            <div
              key={String(item.id)}
              className="rounded-md border border-line bg-surface p-2 text-small"
            >
              <b>{t("trial.number", { number: Number(item.number) })}</b> {textOf(item.aim)}
              {typeof item.program === "string" && (
                <details>
                  <summary className="cursor-pointer text-action">{t("edit.full")}</summary>
                  <pre className="max-h-80 overflow-auto">{item.program}</pre>
                </details>
              )}
            </div>
          ))}
        {data?.items?.length === 0 && <span>{t("objects.none")}</span>}
      </ArchivedDrawing>
      <details>
        <summary className="cursor-pointer text-xs text-action">{t("archive.raw")}</summary>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded border border-line bg-surface p-2 text-xs [overflow-wrap:anywhere]">
          {JSON.stringify({ arguments: call.arguments, given: call.given }, null, 2)}
        </pre>
      </details>
    </div>
  );
}

export function CallView({
  experimentId,
  calls,
  proposal,
}: {
  experimentId: string;
  calls: AgentCall[];
  proposal?: string;
}) {
  const axes = useTaskAxes(experimentId);
  const selected = calls.find((c) => c.given || c.missing);
  const history = useApi<ObjectSet<AgentCall>>(
    selected && proposal
      ? `/v1/experiments/${experimentId}/objects/agent_call?before_proposal=${encodeURIComponent(proposal)}`
      : null,
  );
  const list = selected && proposal && !history.previous ? (history.data?.items ?? calls) : calls;
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!proposal || selected) return;
    const focus = initialCall(calls);
    if (focus) go(archiveRoute(experimentId, focus, proposal), "select");
  }, [calls, selected, experimentId, proposal]);
  useEffect(() => {
    const frame = nav.current;
    const active = frame?.querySelector('[aria-current="true"]');
    if (!frame || !active) return;
    const r = active.getBoundingClientRect(),
      f = frame.getBoundingClientRect();
    if (r.top < f.top) frame.scrollTop += r.top - f.top;
    else if (r.bottom > f.bottom) frame.scrollTop += r.bottom - f.bottom;
  }, [list.length, selected?.id]);
  return (
    <section className="@container min-w-0" data-archive="">
      {history.error && <p className="text-failed">{errorText(history.error)}</p>}
      <div
        className={`grid min-w-0 grid-cols-1 items-start gap-3 ${selected && list.length > 1 ? "@min-[47rem]:grid-cols-[minmax(14rem,0.8fr)_minmax(0,2fr)]" : ""}`}
      >
        <nav
          ref={nav}
          className={`grid min-w-0 gap-1 ${selected ? "max-h-44 overflow-y-auto @min-[47rem]:max-h-[72vh]" : "grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))]"}`}
          aria-label={t("archive.link")}
        >
          {list.map((c) => {
            const Icon = c.sheets
              ? Images
              : c.tool === "look" || c.arguments.type === "figure"
                ? ChartColumn
                : c.tool === "read"
                  ? BookOpen
                  : FileText;
            return (
              <button
                key={c.id}
                type="button"
                data-call={c.id}
                aria-current={selected?.id === c.id ? "true" : undefined}
                className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md border border-line bg-surface p-2 text-left hover:border-action aria-current:border-action aria-current:bg-selected aria-current:text-selected-ink"
                onClick={() =>
                  go(
                    archiveRoute(experimentId, c, proposal),
                    selected && proposal ? "select" : "visit",
                  )
                }
              >
                <Icon className="size-5 shrink-0 text-action" aria-hidden />
                <span className="flex min-w-0 flex-col gap-0.5 text-small [overflow-wrap:anywhere]">
                  <b>{callName(c, axes)}</b>
                  <span className="text-xs text-muted-foreground">
                    #{c.id} · {when(c.at)} {c.sheets > 0 && t("archive.withSheet")}
                  </span>
                  {!c.ok && (
                    <span className="text-xs text-failed">
                      {t("objects.call.failed", { code: c.error ?? "" })}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </nav>
        {selected && <Content key={selected.id} call={selected} experimentId={experimentId} />}
      </div>
    </section>
  );
}
