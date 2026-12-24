// Workers and their conversations. A reply goes to its original line. Reviewing
// a notification never clears it or changes the experiment.
import { useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { api } from "@/api/client";
import type { AgentInfo, AgentKey, PendingReply, TurnPlace, Turns } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog } from "@/components/ui/dialog";
import { t, when } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { WORKERS, workerAt, homeOf, placeOfWorker } from "@/lib/home";
import { go } from "@/lib/route";
import { hasNew, marksOf } from "@/lib/talk";
import { countOf, placesOf, replyLinks } from "@/lib/turns";
import { queryClient, useApi } from "@/lib/useApi";
import { enterToTalk, toLineOfBox, placeKey, useSeenLines, useSideLayout } from "@/lib/viewState";

export function WorkerTabs({
  current,
  experimentId,
  folded,
  right,
  onChoose,
  onUnfold,
  unavailable,
  note,
}: {
  current: AgentKey;
  /** The steward's experiment (the open one, on the library the one opened last; none: none). */
  experimentId: string | null;
  folded: boolean;
  right: boolean;
  onChoose: (agent: AgentKey) => void;
  onUnfold: () => void;
  /** Why a worker cannot be chosen here (none: every one can). */
  unavailable?: (agent: AgentKey) => string | null;
  /** A word under a worker instead of its state (the library: whose workers they are). */
  note?: (agent: AgentKey) => string | null;
}) {
  const [, setLayout] = useSideLayout();
  // Each worker as its own place says: the reception's the library's, the steward's its
  // experiment's; what was read of each, kept per place.
  const library = useApi<{ agents: AgentInfo[] }>("/v1/library/agents").data;
  const experiment = useApi<{ agents: AgentInfo[] }>(
    experimentId ? `/v1/experiments/${experimentId}/agents` : null,
  );
  const [seenLibrary] = useSeenLines(placeKey(null));
  const [seenExperiment] = useSeenLines(placeKey(experimentId));
  const infoOf = (key: AgentKey) =>
    library?.agents.find((a) => a.agent === key && a.place === "library") ??
    (experiment.previous
      ? undefined
      : experiment.data?.agents.find((a) => a.agent === key && a.place === "experiment"));
  const seenOf = (info: AgentInfo | undefined) =>
    info && (info.place === "library" ? seenLibrary : seenExperiment)[info.agent];
  const turns = useApi<Turns>("/v1/turns").data;
  // Whose turns the confirm clears: the library's worker's are every place's, an experiment's
  // worker's its experiment's.
  const [review, setReview] = useState<AgentKey | "replies" | null>(null);
  const [clearing, setClearing] = useState<AgentKey | null>(null);
  const atLibrary = (key: AgentKey) => placeOfWorker(key) === "library";
  const placesFor = (key: AgentKey): TurnPlace[] =>
    atLibrary(key) ? placesOf(turns, null) : experimentId ? placesOf(turns, experimentId) : [];
  const [cleared, setCleared] = useState<TurnPlace[]>([]);
  const reviewing = review && review !== "replies" ? placesFor(review) : [];
  const steward = workerAt("experiment");
  const waiting = infoOf(steward)?.pending ?? [];
  const replies = replyLinks(waiting);
  const openLine = (item: PendingReply) => {
    if (!experimentId) return;
    setReview(null);
    if (typeof item.id === "string") {
      toLineOfBox({
        id: item.id,
        agent: steward,
        experiment_id: experimentId,
        chat_id: item.chat_id,
      });
    } else {
      enterToTalk(experimentId, item.chat_id, item.id);
    }
    if (current !== steward) go(homeOf(steward, experimentId));
  };
  async function clearTurns(key: AgentKey) {
    setClearing(null);
    try {
      const done = await api<{ boxes: number; questions: number; trouble: number }>(
        "/v1/turns/clear",
        {
          body: {
            experiment_id: atLibrary(key) ? null : experimentId,
            reviewed: cleared.flatMap((p) => (p.pending ?? []).map((item) => String(item.id))),
          },
        },
      );
      toast.success(t("turns.clear.done", { count: done.boxes + done.questions + done.trouble }));
    } catch (reason) {
      toast.error(errorText(reason));
    } finally {
      void queryClient.invalidateQueries();
    }
  }
  return (
    // A column per worker and one for the panel's buttons, from the workers there are.
    <div
      role="group"
      aria-label={t("side.workers")}
      style={{ "--workers": WORKERS.length } as React.CSSProperties}
      className={`grid gap-1 border-b border-line p-2 ${folded ? "grid-cols-1 justify-items-center max-[999px]:grid-cols-[repeat(var(--workers),minmax(0,1fr))_auto]" : "grid-cols-[repeat(var(--workers),minmax(0,1fr))_auto]"}`}
    >
      {WORKERS.map((key) => {
        const a = infoOf(key);
        const m = marksOf(a);
        // Lines of its talk not read yet (one may go into an experiment before the reception's
        // answer comes).
        const fresh = key !== current && hasNew(a?.last_event ?? undefined, seenOf(a));
        const places = placesFor(key);
        const count = countOf(places);
        // An experiment's worker's "!": something failed or went out of date in it.
        const trouble = !atLibrary(key) && places.some((p) => p.trouble > 0);
        const why = unavailable?.(key) ?? null;
        const state = why
          ? why
          : note?.(key)
            ? (note(key) as string)
            : atLibrary(key)
              ? t("side.state.all", { count })
              : trouble
                ? t("side.state.trouble")
                : count
                  ? t("side.state.count", { count })
                  : m.working
                    ? t("side.state.working")
                    : fresh
                      ? t("side.new")
                      : t("side.state.idle");
        const hasReplies = current === steward && key === steward && replies.length > 0;
        const badge = trouble
          ? t("turns.issue", { count: a?.trouble ?? 0 })
          : t("turns.items", { count });
        const label = `${t(`agent.${key}`)} (${t(`agent.does.${key}`)}) ${state}`;
        return (
          <div
            key={key}
            className={`relative flex min-w-0 flex-col items-center justify-center ${folded && hasReplies ? "max-[999px]:flex-row max-[999px]:gap-2" : ""}`}
          >
            <div className={`relative ${folded && hasReplies ? "max-[999px]:w-20" : ""} w-full`}>
              <button
                type="button"
                aria-current={key === current ? "true" : undefined}
                aria-label={label}
                title={label}
                disabled={Boolean(why)}
                onClick={() => onChoose(key)}
                className={`flex w-full min-w-0 cursor-pointer flex-col items-center gap-0.5 rounded-lg px-0.5 py-1.5 hover:bg-hover disabled:cursor-default disabled:opacity-50 ${key === current ? "bg-selected" : ""}`}
              >
                <span
                  className={`relative grid size-10 place-items-center rounded-[10px] border bg-surface text-heading font-semibold text-action ${key === current ? "border-2 border-action" : "border-line"}`}
                >
                  {t(`agent.${key}.icon`)}
                  {m.working && (
                    <span className="absolute -right-1.5 -bottom-1.5 size-3 animate-spin rounded-full border-2 border-processing border-t-transparent bg-surface motion-reduce:animate-none" />
                  )}
                  {fresh && (
                    <span
                      title={t("side.new.title", { agent: t(`agent.${key}`) })}
                      className="absolute -top-1.5 -left-2 z-10 rounded-lg bg-action px-1 text-tiny leading-[15px] font-bold text-white"
                    >
                      {t("side.new")}
                    </span>
                  )}
                </span>
                <span
                  className={`text-center text-note leading-tight ${key === current ? "font-semibold text-ink" : "text-muted-foreground"}`}
                >
                  {t(`agent.${key}`)}
                </span>
                {/* Its main role, small; the library says whose they are. */}
                {!folded && !hasReplies && (
                  <span className="max-w-full min-w-0 text-center text-tiny leading-tight text-muted-foreground [overflow-wrap:anywhere]">
                    {why ?? note?.(key) ?? <Role text={t(`agent.role.${key}`)} />}
                  </span>
                )}
              </button>
              {count > 0 && !why && (
                <button
                  type="button"
                  data-notices={key}
                  aria-haspopup="dialog"
                  aria-label={badge}
                  title={badge}
                  onClick={() => setReview(key)}
                  className="absolute top-0 left-[calc(50%+5px)] grid size-7 cursor-pointer place-items-center rounded-full hover:ring-1 hover:ring-action"
                >
                  <span
                    className={`min-w-[18px] rounded-full px-1 text-center text-note leading-[18px] font-semibold ${trouble ? "bg-failed text-white" : hasReplies ? "bg-sheet text-action" : "bg-processing text-ink"}`}
                  >
                    {trouble ? "!" : hasReplies ? "…" : count}
                  </span>
                </button>
              )}
            </div>
            {hasReplies && (
              <Button
                data-replies=""
                title={replies.length === 1 ? replies[0].title : t("turns.replies")}
                aria-haspopup={replies.length > 1 ? "dialog" : undefined}
                onClick={() => (replies.length === 1 ? openLine(replies[0]) : setReview("replies"))}
                className="max-w-full whitespace-normal rounded-md border-transparent bg-selected px-1.5 py-1 text-small font-medium text-selected-ink hover:border-action pointer-coarse:min-h-[44px]"
              >
                {t("turns.short", { count: replies.length })}
              </Button>
            )}
          </div>
        );
      })}
      <Dialog
        open={review !== null}
        onOpenChange={(open) => {
          if (!open) setReview(null);
        }}
        title={
          review === "replies"
            ? t("turns.replies")
            : review === steward
              ? t("turns.review", { agent: t(`agent.${steward}`) })
              : t("turns.reviewAll")
        }
      >
        <div className="flex flex-col gap-2 px-5 py-3">
          {review === "replies" || review === steward ? (
            <NoticeList items={review === "replies" ? replies : waiting} onOpen={openLine} />
          ) : (
            reviewing.map((p) => (
              <Button
                key={p.experiment_id ?? "library"}
                variant="link"
                className="flex min-h-[44px] flex-col items-start gap-1 whitespace-normal border-b border-line py-2 text-left no-underline"
                onClick={() => {
                  setReview(null);
                  const only = p.pending?.length === 1 ? p.pending[0] : null;
                  if (only) {
                    const worker = p.experiment_id ? steward : workerAt("library");
                    if (typeof only.id === "string")
                      toLineOfBox({
                        id: only.id,
                        agent: worker,
                        experiment_id: p.experiment_id,
                        chat_id: only.chat_id,
                      });
                    else enterToTalk(p.experiment_id, only.chat_id, only.id);
                    if (
                      p.experiment_id &&
                      (current !== steward || p.experiment_id !== experimentId)
                    )
                      go(homeOf(steward, p.experiment_id));
                    if (!p.experiment_id) onChoose(worker);
                    return;
                  }
                  if (p.experiment_id) {
                    if (p.experiment_id === experimentId && current === steward) setReview(steward);
                    else go(homeOf(steward, p.experiment_id));
                  } else onChoose(workerAt("library"));
                }}
              >
                <b>
                  {p.number && `#${p.number} `}
                  {p.name ?? t("turns.library")}
                </b>
                <span className="text-small text-muted-foreground">
                  {t("turns.place", { boxes: p.boxes, questions: p.questions, trouble: p.trouble })}
                </span>
              </Button>
            ))
          )}
          {!(review === "replies" ? replies.length : reviewing.length) && (
            <span>{t("turns.empty")}</span>
          )}
          {review !== "replies" && reviewing.length > 0 && (
            <Button
              variant="link"
              className="mt-2 self-end text-small"
              onClick={() => {
                setCleared(reviewing);
                setClearing(review);
                setReview(null);
              }}
            >
              {t(review === steward ? "turns.clear.place" : "turns.clear.all")}
            </Button>
          )}
        </div>
      </Dialog>
      <Confirm
        open={clearing !== null}
        title={t("turns.clear.title", { count: countOf(cleared) })}
        message={t("turns.clear.how")}
        confirm={t("turns.clear.do")}
        cancel={t("reply.cancel")}
        onConfirm={() => clearing && void clearTurns(clearing)}
        onCancel={() => setClearing(null)}
      >
        <ul className="m-0 flex flex-col list-none gap-2 px-5 pb-4">
          {cleared.map((p) => (
            <li
              key={p.experiment_id ?? "library"}
              className="flex flex-col gap-1 [overflow-wrap:anywhere]"
            >
              <b>
                {p.number && `#${p.number} `}
                {p.name ?? t("turns.library")}
              </b>
              <span className="text-muted-foreground">
                {t("turns.place", { boxes: p.boxes, questions: p.questions, trouble: p.trouble })}
              </span>
              {p.pending?.map((item) => (
                <span className="text-small" key={item.id}>
                  {t(`turns.item.${item.kind}`)}　{item.title || when(item.created_at)}
                </span>
              ))}
            </li>
          ))}
        </ul>
      </Confirm>
      {folded && (
        <button
          type="button"
          aria-label={t("side.unfold")}
          title={t("side.unfold")}
          onClick={onUnfold}
          className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-line bg-surface text-ink hover:bg-hover pointer-coarse:size-[44px]"
        >
          {right ? <PanelRightOpen className="size-4" /> : <PanelLeftOpen className="size-4" />}
        </button>
      )}
      {/* The panel's own look, beside the workers' row it changes: to the other side, and
          folding. */}
      {!folded && (
        <div className="flex flex-col items-end gap-1 justify-self-end">
          <button
            type="button"
            aria-label={t(right ? "side.toLeft" : "side.toRight")}
            title={t(right ? "side.toLeft" : "side.toRight")}
            onClick={() => setLayout({ right: !right })}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-line bg-surface text-ink hover:bg-hover max-[999px]:hidden"
          >
            {right ? <ArrowLeft className="size-4" /> : <ArrowRight className="size-4" />}
          </button>
          <button
            type="button"
            aria-label={t("side.fold")}
            title={t("side.fold")}
            onClick={() => setLayout({ folded: true })}
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border border-line bg-surface text-ink hover:bg-hover pointer-coarse:size-[44px]"
          >
            {right ? <PanelRightClose className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>
      )}
    </div>
  );
}

/** A role in two parts joined by a middle dot breaks only there; other words wrap as they
 * are. */
const DOT = "\u30fb";
function Role({ text }: { text: string }) {
  const parts = text.split(DOT);
  if (parts.length < 2) return <>{text}</>;
  return (
    <>
      {parts.map((part, index) => (
        <span key={index} className="inline-block">
          {part}
          {index < parts.length - 1 ? DOT : ""}
        </span>
      ))}
    </>
  );
}

function NoticeList({
  items,
  onOpen,
}: {
  items: PendingReply[];
  onOpen: (item: PendingReply) => void;
}) {
  const replies = replyLinks(items);
  const issues = items.filter((item) => !replies.includes(item));
  return (
    <>
      {[...replies, ...issues].map((item) => (
        <Button
          key={item.kind + item.id}
          data-notice-kind={item.kind}
          variant="link"
          onClick={() => onOpen(item)}
          className="flex min-h-[44px] w-full flex-col items-start gap-1 whitespace-normal border-b border-line py-2 text-left no-underline"
        >
          <span className="flex w-full flex-wrap items-center justify-between gap-2 text-small">
            <b className={replies.includes(item) ? "text-action" : "text-failed"}>
              {t(`turns.${item.kind}`)}
            </b>
            <span className="text-muted-foreground">{when(item.created_at)}</span>
          </span>
          <span className="line-clamp-2 [overflow-wrap:anywhere]">
            {item.title || t("turns.resolve")}
          </span>
        </Button>
      ))}
    </>
  );
}
