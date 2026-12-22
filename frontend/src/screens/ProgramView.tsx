// Compare the explicit settings, then inspect the source without changing the proposal.
import { NetworkSummary } from "./NetworkView";
import { ProposalChart } from "./ProposalChart";
import { Criterion, Hypothesis, ProposalGoal, RelatedIdeas } from "./ProposalReview";
import { LayerPreview } from "./LayerChange";
import { ProposalEvidence } from "./ProposalEvidence";
import { ArrowRight, FileCode2, GitCompareArrows } from "lucide-react";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { actorName } from "@/lib/actors";
import { toLineOfBox } from "@/lib/viewState";
import { go, showPath } from "@/lib/route";
import {
  editName,
  editScale,
  programWhere,
  sourceLines,
  type Edit,
  type Program,
} from "@/lib/program";

function Value({ value, scale, after }: { value: Edit["after"]; scale?: number; after?: boolean }) {
  if (value === null)
    return (
      <span className="rounded border border-dashed border-line px-2 py-1.5 text-center text-xs text-muted-foreground">
        {t("edit.none")}
      </span>
    );
  return (
    <span
      className={`flex min-w-0 flex-col justify-center gap-1.5 rounded border px-3 py-2 tabular-nums [overflow-wrap:anywhere] ${after ? "border-action/40 bg-selected text-action" : "border-line bg-sheet"}`}
    >
      <b>{String(value)}</b>
      {scale !== undefined && (
        <span className="h-2 rounded bg-track">
          <span
            style={{ width: `${scale * 100}%` }}
            className={`block h-full rounded ${after ? "bg-action" : "bg-muted-foreground"}`}
          />
        </span>
      )}
    </span>
  );
}

const colors = {
  added: "bg-added",
  removed: "bg-failed/10",
  same: "",
  hunk: "text-muted-foreground",
};
const signs = { added: "+ ", removed: "- ", same: "  ", hunk: "" };

export function ProgramView({
  experimentId,
  data,
  archived = false,
}: {
  experimentId: string;
  data: Program;
  archived?: boolean;
}) {
  const { base, proposal, edits, lines } = data;
  const active = (edits ?? data.initial)?.find((e) => e.id === data.edit);
  const select = (edit?: Edit) =>
    go({
      screen: "objects",
      experimentId,
      type: "figure",
      id: null,
      title: edit ? editName(edit).slice(0, 170) : proposal ? t("edit.proposal") : "",
      where: programWhere(data, edit),
    });
  const original = base == null ? t("edit.input") : t("trial.number", { number: base });
  const after = proposal ? t("edit.after") : t("trial.number", { number: data.trial! });
  const source = sourceLines(lines);
  const chosen = source.findIndex(
    (l) =>
      active &&
      (((l.kind === "added" || (data.initial && l.kind === "same")) && l.line === active.line) ||
        (l.kind === "removed" && l.prev === active.before_line)),
  );
  const review = proposal ? data.review : undefined;
  const mainEdits = edits?.filter((edit) => edit.network || edit.kind === "model") ?? [];
  const settings = edits?.filter((edit) => !mainEdits.includes(edit)) ?? [];
  const group = mainEdits.length > 0 && settings.length > 2;
  const measured = review?.later;
  const modules = [...mainEdits, ...(data.initial ?? [])]
    .filter((edit) => edit.network)
    .map((edit) => edit.field);
  const renderEdit = (edit: Edit) => {
    if (edit.network)
      return (
        <button
          type="button"
          key={edit.id}
          disabled={archived}
          aria-pressed={active === edit}
          onClick={() => select(edit === active ? undefined : edit)}
          className="min-w-0 cursor-pointer rounded-md border border-line bg-surface p-2 text-left hover:border-action aria-pressed:border-action aria-pressed:ring-1 aria-pressed:ring-action"
        >
          <LayerPreview edit={edit} network={edit.network} expanded={active === edit || archived} />
        </button>
      );
    const scale = editScale(edit);
    return (
      <button
        key={edit.id}
        type="button"
        aria-pressed={active === edit}
        disabled={archived}
        onClick={() => select(edit === active ? undefined : edit)}
        className="grid min-w-0 cursor-pointer grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 rounded-md border border-line bg-surface p-2 text-left text-body hover:border-action aria-pressed:border-action aria-pressed:ring-1 aria-pressed:ring-action @min-[38rem]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_minmax(0,1fr)]"
      >
        <span className="col-span-3 flex min-w-0 flex-col items-start [overflow-wrap:anywhere] @min-[38rem]:col-span-1">
          <span className="text-xs text-muted-foreground">
            {t(`edit.type.${edit.kind}`)} {edit.target}
          </span>
          <b>{edit.field === "lr" ? t("edit.learningRate") : edit.field}</b>
        </span>
        <Value value={edit.before} scale={scale?.before} />
        <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
        <Value value={edit.after} scale={scale?.after} after />
      </button>
    );
  };
  const declarations = data.initial ?? [];
  const groups = declarations.filter(
    (e) =>
      e.kind === "group" &&
      e.field === "lr" &&
      typeof e.after === "number" &&
      (e.after as number) >= 0,
  );
  const maxRate = Math.max(0, ...groups.map((g) => Number(g.after)));
  const changes = (
    <div className="@container flex min-w-0 flex-col gap-2" data-changes="">
      {review && (
        <Hypothesis
          key={proposal}
          experimentId={experimentId}
          review={review}
          archived={archived}
        />
      )}
      {(edits === null || data.initial === null) && (
        <span className="text-muted-foreground">{t("edit.unreadable")}</span>
      )}
      {declarations.length > 0 && (
        <div className="flex flex-col gap-1.5" data-initial="">
          <b className="text-small">{t("review.initial")}</b>
          <div className="flex min-w-0 flex-wrap gap-1.5">
            {declarations
              .filter((e) => !groups.includes(e))
              .map((edit) =>
                edit.network ? (
                  renderEdit(edit)
                ) : (
                  <button
                    key={edit.id}
                    type="button"
                    className="flex min-w-0 cursor-pointer flex-col items-start rounded border border-line bg-sheet px-2 py-1 text-left text-small [overflow-wrap:anywhere] hover:border-action aria-pressed:border-action"
                    disabled={archived}
                    aria-pressed={edit === active}
                    onClick={() => select(active === edit ? undefined : edit)}
                  >
                    <span className="text-xs text-muted-foreground">{edit.field}</span>
                    <b>{String(edit.after)}</b>
                  </button>
                ),
              )}
          </div>
          {groups.length > 0 && (
            <>
              <span className="text-xs text-muted-foreground">{t("review.initialRate")}</span>
              {groups.map((edit) => (
                <button
                  key={edit.id}
                  type="button"
                  disabled={archived}
                  aria-pressed={edit === active}
                  onClick={() => select(active === edit ? undefined : edit)}
                  className="grid cursor-pointer grid-cols-[minmax(0,1fr)_minmax(0,2fr)_5rem] items-center gap-2 rounded border border-line px-2 py-1 text-left text-small hover:border-action aria-pressed:border-action"
                >
                  <b className="[overflow-wrap:anywhere]">{edit.target}</b>
                  <span className="h-2 rounded bg-track">
                    <span
                      className="block h-full rounded bg-action"
                      style={{ width: (maxRate ? (100 * Number(edit.after)) / maxRate : 0) + "%" }}
                    />
                  </span>
                  <span className="text-right tabular-nums [overflow-wrap:anywhere]">
                    {String(edit.after)}
                  </span>
                </button>
              ))}
            </>
          )}
        </div>
      )}
      {edits && edits.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-x-3 text-small">
            <GitCompareArrows aria-hidden className="size-4" />
            <b>{t("edit.fromCode")}</b>
            {base && !archived && (
              <Button variant="link" size="small" onClick={() => showPath(experimentId, base)}>
                {original}
              </Button>
            )}
            <ArrowRight aria-hidden className="size-4" />
            <b className="text-action">{after}</b>
            {active && (
              <Button className="ml-auto" variant="link" onClick={() => select()}>
                {t("edit.all")}
              </Button>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            {mainEdits.map(renderEdit)}
            {group ? (
              <details open={!!active && settings.includes(active)}>
                <summary className="cursor-pointer text-small text-action">
                  {t("review.settings", { n: settings.length })}
                </summary>
                <div className="mt-1 flex min-w-0 flex-col gap-1.5">{settings.map(renderEdit)}</div>
              </details>
            ) : (
              settings.map(renderEdit)
            )}
          </div>
        </>
      )}
      {chosen >= 0 && (
        <pre
          data-edit-code=""
          className="m-0 max-h-52 overflow-auto rounded border border-line bg-sheet p-2 text-small leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]"
        >
          {source.slice(Math.max(0, chosen - 1), chosen + 3).map((l, i) => (
            <div
              key={i}
              className={data.initial && l.line === active?.line ? "bg-selected" : colors[l.kind]}
            >
              {l.line ?? l.prev} {signs[l.kind]}
              {l.text.trimStart()}
            </div>
          ))}
        </pre>
      )}

      {measured &&
        measured.scored > 0 &&
        !archived &&
        (mainEdits.length > 0 || declarations.length > 0) && (
          <div data-measured-network="" className="border-t border-line pt-1.5">
            <NetworkSummary trial={measured.trial} experimentId={experimentId} proposed={modules} />
          </div>
        )}
      {review && (
        <Criterion
          experimentId={archived ? undefined : experimentId}
          review={review}
          base={data.base}
        />
      )}
    </div>
  );
  return (
    <section className="@container flex min-w-0 flex-col gap-2" data-program="">
      {proposal && (
        <div className="flex flex-wrap items-center gap-2">
          {data.state && (
            <span className="rounded bg-draft px-2 py-1 text-xs" data-proposal-state="">
              {data.decided_by && <b>{actorName(data.decided_by)} · </b>}
              {t(`work.box.state.${data.state}`)}
            </span>
          )}
          <b className="min-w-0 [overflow-wrap:anywhere]">{data.title}</b>
          {data.decline_reason && (
            <span className="rounded bg-selected px-2 py-1 text-xs [overflow-wrap:anywhere]">
              {t("reply.declineText", { text: data.decline_reason })}
            </span>
          )}
          {!archived && data.agent && data.state === "open" && (
            <Button
              variant="link"
              className="ml-auto text-xs pointer-coarse:min-h-[44px] pointer-coarse:px-2 pointer-coarse:text-body"
              onClick={() =>
                toLineOfBox({
                  id: proposal,
                  agent: data.agent!,
                  chat_id: data.chat_id,
                  experiment_id: experimentId,
                })
              }
            >
              {t("summary.decide")}
            </Button>
          )}
        </div>
      )}
      {review && proposal ? (
        <>
          <ProposalGoal
            key={proposal}
            experimentId={experimentId}
            review={review}
            base={base}
            archived={archived}
          />
          <div
            className="grid min-w-0 gap-3 @min-[45rem]:grid-cols-[minmax(0,1.12fr)_minmax(0,1fr)]"
            data-review=""
          >
            <ProposalChart
              review={review}
              proposal={proposal}
              edit={active?.id}
              experimentId={experimentId}
              archived={archived}
            />
            {changes}
          </div>
          <RelatedIdeas
            key={proposal + "-ideas"}
            review={review}
            experimentId={experimentId}
            archived={archived}
          />
        </>
      ) : (
        changes
      )}
      <details key={proposal ?? data.trial} open={!edits?.length && !proposal}>
        <summary className="cursor-pointer text-small text-action">
          <FileCode2 className="mr-1 inline size-4" aria-hidden />
          {t("edit.full")}
        </summary>
        <p className="my-1 text-small text-muted-foreground">
          {base === null
            ? t("figure.programFirst")
            : lines.length === 0
              ? t("figure.programSame", { base })
              : t("figure.programAgainst", { base })}
        </p>
        {lines.length > 0 && (
          <pre className="m-0 max-h-[480px] overflow-auto rounded-sm border border-line bg-sheet p-2 text-small leading-snug">
            {source.map((l, i) => (
              <div key={i} className={colors[l.kind]}>
                <span className="inline-block w-12 text-right text-muted-foreground">
                  {l.line ?? l.prev}{" "}
                </span>
                {signs[l.kind]}
                {l.text}
              </div>
            ))}
          </pre>
        )}
      </details>
      {proposal && !archived && <ProposalEvidence experimentId={experimentId} data={data} />}
    </section>
  );
}
