// The talk with a worker in its place (annotation's screens/Talk.tsx), every worker's alike: the
// steward in an experiment, the reception at the library. Its chats (new, history, delete), its lines (each by
// WorkEvent), the unread divider and the chat that has unread lines, a line asked to be shown,
// the answer going (what the worker is doing now, stop), the field, and a number alone answering
// a question or a box. How the right follows the talk is the place's (TalkRight); the right never
// changes the left, and what it shows goes with the words (looking).
import { type ReactNode, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api } from "@/api/client";
import type {
  AgentChat,
  AgentEvent,
  AgentInfo,
  AgentKey,
  Experiment,
  JobList,
  Proposal,
  QuestionOption,
  Shown,
} from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { calledName } from "@/lib/library";
import { answeringJobs, answeringSince, doingWords, secondsSince, useNow } from "@/lib/elapsed";
import { errorText } from "@/lib/errorText";
import { waitText } from "@/lib/work";
import { typedChoice } from "@/lib/propose";
import {
  focusAsk,
  hasNew,
  historyWords,
  type LookingAt,
  rightWords,
  shownSubject,
  sameSubject,
  marksOf,
  optionWords,
  toldByCard,
  turnBoxOf,
} from "@/lib/talk";
import { useTaskAxes } from "@/lib/figures";
import { queryClient, useApi } from "@/lib/useApi";
import {
  placeKey,
  toLineOfBox,
  sendAskDraft,
  useSendingDraft,
  useAskDrafts,
  useDraftSubject,
  useChatOf,
  useLineToShow,
  useSeenLines,
  useSideLayout,
} from "@/lib/viewState";
import { AskForm } from "./AskForm";
import { ChatList } from "./ChatList";
import { ProposalReply } from "./ProposalReply";
import { WorkEvent } from "./WorkEvent";

/** How a place's right follows its talk: an experiment's moves within it, the library's opens an
 * experiment. Every way the talk moves the right goes through these. */
export interface TalkRight {
  /** The right goes to what the newest of these lines points at. asked: the person pressed (a
   * question answered); else new lines of the talk, where the place lets them move it. */
  follow: (lines: AgentEvent[], asked: boolean) => void;
  /** A box's things on the right (its "see"); none: "see" goes to the line it is answered in. */
  seeBox?: (id: string) => void;
  /** The set a line showed, on the right. */
  seeShown?: (shown: Shown) => void;
  /** Whether the right shows a box, or what a line showed, already (its link says so). */
  boxOnRight: (id: string) => boolean;
  shownOnRight: (line: AgentEvent) => boolean;
  reportLinks?: (line: AgentEvent) => ReactNode;
  /** A server's line with a place on the right and no box: whether the right shows it already;
   * null: none. Its "see" goes there. */
  noteOnRight?: (line: AgentEvent) => boolean | null;
  seeNote?: (line: AgentEvent) => void;
  /** A box decided in the talk: its place. */
  decided?: (box: Proposal) => void;
  /** A place an open line names (the library's worker). */
  open?: (place: Record<string, unknown>) => void;
  /** Talk with the steward of an experiment (a request handed there). */
  go?: (experimentId: string) => void;
}

export function Talk({
  place,
  agent,
  looking,
  scope,
  right,
}: {
  /** The worker's place: an experiment's id, or the library (null). */
  place: string | null;
  agent: AgentKey;
  /** What the person looks at on the right, sent with the words. */
  looking?: LookingAt;
  /** What the right shows, in words (the field says where the words go with). */
  scope: string;
  right: TalkRight;
}) {
  const key = placeKey(place);
  const base = place ? `/v1/experiments/${place}` : "/v1/library";
  const [layout] = useSideLayout();
  const [seen, setSeen] = useSeenLines(key);
  const agents = useApi<{ agents: AgentInfo[] }>(`${base}/agents`);
  const info = agents.data?.agents.find((a) => a.agent === agent);
  // The chat talked in (none chosen: the worker's latest) and the worker's history.
  const [chatOf, setChat] = useChatOf(key);
  const chosen = chatOf[agent];
  const [creating, setCreating] = useState(false);
  const events = useApi<{ events: AgentEvent[]; answering: boolean; chat_id: number }>(
    `${base}/agents/${agent}/events${chosen ? `?chat=${chosen}` : ""}`,
  );
  const chats = useApi<{ chats: AgentChat[] }>(`${base}/agents/${agent}/chats`);
  const chat = events.data?.chat_id ?? null;
  // A click on New already changed the intended recipient of the next message.
  const switching =
    creating || events.previous || !events.data || (chosen != null && chosen !== chat);
  const lines = events.data?.events ?? [];
  const answering = Boolean(events.data?.answering);
  // This chat's answers going or waiting (a request's job is of the chat its line is in).
  const jobs = useApi<JobList>(answering ? "/v1/jobs" : null);
  const lineIds = new Set(lines.map((e) => e.id));
  const going = answeringJobs(jobs.data?.jobs ?? [], agent, lineIds);
  // Since when this answer was asked for, counted on while it goes.
  const asked = answeringSince(jobs.data?.jobs ?? [], agent, lineIds);
  const nowMs = useNow(answering);
  const [history, setHistory] = useState(false);
  // The library's lines name experiments: by number and name, one not there said so.
  const experiments = useApi<{ experiments: Experiment[] }>(place ? null : "/v1/experiments");
  const nameOf = place
    ? undefined
    : (id: string) => {
        const found = experiments.data?.experiments.find((e) => e.id === id);
        return found ? calledName(found) : experiments.data ? null : id;
      };
  const proposals = useApi<{ proposals: Proposal[] }>(`${base}/proposals`);
  const [lineToShow, setLineToShow] = useLineToShow(key);
  // The recent list only carries twenty old decisions. Fetch the actual
  // proposal on demand, keeping it available after the temporary mark fades.
  const [fetchedId, keepId] = useState<string | null>(null);
  const requested = lineToShow?.startsWith("box:") ? lineToShow.slice(4) : null;
  const focusedId = requested ?? fetchedId;
  const recent = (id: string) => proposals.data?.proposals.find((p) => p.id === id);
  const old = useApi<Proposal>(
    place && focusedId && proposals.data && !recent(focusedId)
      ? `${base}/objects/proposal/${encodeURIComponent(focusedId)}`
      : null,
  );
  const boxOf = (id: string) =>
    recent(id) ?? (!old.previous && old.data?.id === id ? old.data : undefined);
  const focused = focusedId ? boxOf(focusedId) : undefined;
  useEffect(() => {
    if (requested) keepId(requested);
  }, [requested]);
  // The task's words a looked figure's title says.
  const axes = useTaskAxes(place);
  // What a person is writing, per worker.
  const sending = useSendingDraft(key, agent);
  const [drafts, setDraft] = useAskDrafts(key);
  const text = drafts[agent] ?? "";
  const [subject, setSubject] = useDraftSubject(key, agent);
  const pinned = shownSubject(subject);
  const moved = !sameSubject(subject, looking) && Boolean(subject);
  const setText = (next: string) => {
    if (!text.trim() && next.trim() && !subject && looking?.showing && right.seeShown)
      setSubject(looking);
    setDraft(agent, next);
  };
  // A proposal is answered in the first line it is in; a later line pointing at it leads to it.
  const firstLine = new Map<string, number>();
  for (const line of lines) {
    const ids = Array.isArray(line.data?.proposal_ids) ? (line.data.proposal_ids as string[]) : [];
    for (const id of ids) if (!firstLine.has(id)) firstLine.set(id, line.id);
  }
  const separate =
    focused &&
    !events.previous &&
    !firstLine.has(focused.id) &&
    focused.agent === agent &&
    focused.chat_id === chat
      ? focused
      : undefined;
  const waitingHere = [...firstLine.keys(), ...(separate ? [separate.id] : [])]
    .map((id) => boxOf(id))
    .filter((box): box is Proposal => Boolean(box && box.waiting));
  const choices = useRef<HTMLLIElement>(null);
  const newest = lines.filter((e) => e.kind !== "note").at(-1);
  const openQuestion = newest?.kind === "question" && !newest.closed_at;
  const numbered =
    waitingHere.length === 1 && !openQuestion && !events.previous && !proposals.previous;
  // While the worker works or answers, everything shown is read again by the one watch of the
  // line of work (lib/workWatch).

  // Where the unread lines begin, as the talk is opened (at the first unread line with a
  // divider, as chat apps do). Taken before the lines are marked seen below.
  const [unreadFrom, setUnreadFrom] = useState<number | null>(null);
  useEffect(() => {
    setUnreadFrom(seen[agent] ?? null);
    // Only on opening another worker or place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agent, key]);
  // Unread lines in another chat than the one shown: that chat is opened, once on opening the
  // worker.
  const movedFor = useRef<string | null>(null);
  useEffect(() => {
    if (unreadFrom === null || !info || !events.data) return;
    const opened = `${key}:${agent}:${unreadFrom}`;
    if (movedFor.current === opened) return;
    movedFor.current = opened;
    // A deliberate jump to a waiting item takes priority over unread lines elsewhere.
    if (lineToShow) return;
    const other = info.last_event_chat;
    if (hasNew(info.last_event ?? undefined, unreadFrom) && other && other !== events.data.chat_id)
      setChat(agent, other);
  }, [unreadFrom, agent, info, events.data, key, setChat, lineToShow]);
  // The lines shown: a box's outcome is said by its card when the card is in this talk.
  const shownLines = lines.filter((e) => !toldByCard(e, firstLine));
  const firstUnread =
    unreadFrom === null
      ? undefined
      : shownLines.find((e) => e.id > unreadFrom && e.kind !== "human");
  // The lines of the worker talked with are seen while its talk is open.
  const last = info?.last_event ?? undefined;
  useEffect(() => {
    if (!layout.folded && last !== undefined && hasNew(last, seen[agent])) setSeen(agent, last);
  });

  // Opened at one line (a box's line): brought into view and marked for a moment.
  const shownHere = useRef<string | null>(null);
  useEffect(() => {
    if (!lineToShow || switching || shownHere.current === lineToShow) return;
    const line = document.querySelector<HTMLElement>(
      lineToShow.startsWith("box:")
        ? `[data-box="${CSS.escape(lineToShow.slice(4))}"]`
        : `[data-line="${CSS.escape(lineToShow)}"]`,
    );
    if (!line) return;
    shownHere.current = lineToShow;
    line.scrollIntoView({ block: "center" });
    line.classList.add("ring-4", "ring-processing");
    window.setTimeout(() => {
      line.classList.remove("ring-4", "ring-processing");
      if (shownHere.current === lineToShow) {
        shownHere.current = null;
        setLineToShow(null);
      }
    }, 4000);
  }, [lineToShow, events.data, switching, focused, setLineToShow]);
  const end = useRef<HTMLLIElement>(null);
  const lastLine = lines.at(-1)?.id;
  const latestReply = shownLines
    .filter((event) => event.kind === "ai" || event.kind === "question")
    .at(-1)?.id;
  const [below, setBelow] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const root = end.current?.parentElement;
    const reply = root?.querySelector<HTMLElement>(`[data-line="${latestReply}"] p`);
    if (!root || !reply) return;
    // Watch the words, not the proposal/details below them. Respect an unread
    // marker or a visit to an earlier decision when a reply is off screen.
    const observer = new IntersectionObserver(
      ([{ boundingClientRect: rect, rootBounds: bounds }]) => {
        setBelow(bounds && rect.bottom > bounds.bottom && rect.top > bounds.top ? reply : null);
      },
      { root, threshold: [0, 1] },
    );
    observer.observe(reply);
    return () => {
      observer.disconnect();
      setBelow(null);
    };
  }, [latestReply, events.data?.chat_id]);
  // Opened with unread lines: at the first of them, once; afterwards a new line goes to the end.
  const openedAt = useRef<string | null>(null);
  // Braces: scrollIntoView returns a promise in Chrome now, which React would take for the
  // effect's cleanup.
  useEffect(() => {
    if (lineToShow || !events.data) return;
    const at = `${agent}:${events.data.chat_id}`;
    if (openedAt.current !== at && firstUnread) {
      openedAt.current = at;
      document.querySelector(`[data-line="${firstUnread.id}"]`)?.scrollIntoView({ block: "start" });
      return;
    }
    openedAt.current = at;
    end.current?.scrollIntoView({ block: "nearest" });
    // The line to show decides on its own; only a new line or worker moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastLine, agent, events.data?.chat_id]);

  // New lines of the talk move the right, as the place lets them; never on opening the talk or
  // another chat (the right is as it was).
  const followed = useRef<{ chat: number; line: number } | null>(null);
  useEffect(() => {
    const data = events.data;
    if (!data) return;
    const newest = data.events.at(-1)?.id ?? 0;
    const before = followed.current;
    followed.current = { chat: data.chat_id, line: newest };
    if (!before || before.chat !== data.chat_id) return;
    const fresh = data.events.filter((e) => e.id > before.line && e.kind !== "human");
    if (fresh.length && !text.trim()) right.follow(fresh, false);
    // Only new lines move it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [events.data]);

  async function act(task: () => Promise<unknown>, done?: string) {
    try {
      await task();
      if (done) toast.success(done);
    } catch (reason) {
      toast.error(errorText(reason));
    } finally {
      void queryClient.invalidateQueries();
    }
  }
  const toBox = (id: string) => {
    const card = document.querySelector(`[data-box="${CSS.escape(id)}"]`);
    if (card) card.scrollIntoView({ block: "center" });
    else setLineToShow(`box:${id}`);
  };
  // A question's option chosen: the server sends its words, as shown here, on.
  const answer = (event: AgentEvent, option: number) => {
    // The right shows what the question is about at once, not after the answer.
    right.follow([event], true);
    const chosenOption = (event.data?.options as QuestionOption[] | undefined)?.[option];
    void act(() =>
      api(`${base}/agents/${agent}/events/${event.id}/answer`, {
        body: { option, ...(chosenOption ? { words: optionWords(chosenOption) } : {}) },
      }),
    );
  };
  // "Other", after the options: the person writes it in the field.
  const other = focusAsk;
  // A number alone answers the talk's newest line when it is an open question (the server's own
  // lines after it do not count), as pressing its option does; "1" or "2" alone answers the
  // only waiting proposal otherwise. Never guess the proposal from an open trial.
  const answered = (words: string): boolean => {
    const number = /^\s*([1-4])\s*$/.exec(words.normalize("NFKC"));
    const options = Array.isArray(newest?.data?.options) ? newest.data.options.length : 0;
    if (openQuestion && number && options) {
      if (Number(number[1]) === options + 1) {
        setText("");
        other();
        return true;
      }
      if (Number(number[1]) <= options) {
        setText("");
        answer(newest, Number(number[1]) - 1);
        return true;
      }
    }
    const choice = typedChoice(words);
    if (!choice || openQuestion || !waitingHere.length) return false;
    if (!numbered) {
      if (choices.current) {
        setText("");
        choices.current.focus({ preventScroll: true });
        choices.current.scrollIntoView({ block: "nearest" });
      }
      return true;
    }
    const box = waitingHere[0];
    const button = document.querySelector<HTMLButtonElement>(
      `[data-box="${CSS.escape(box.id)}"] button[data-choice="${choice}"]`,
    );
    toBox(box.id);
    if (button && !button.disabled) {
      setText("");
      button.click();
    }
    return true;
  };
  const send = (words: string) => {
    if (sending || switching) return;
    if (!moved && answered(words)) return;
    const context = subject ?? looking;
    void act(() =>
      sendAskDraft(key, agent, () =>
        api(`${base}/agents/${agent}/messages`, {
          body: { text: words, chat_id: chat, ...(context ? { looking_at: context } : {}) },
        }),
      ),
    );
  };
  const name = t(`agent.${agent}`);
  const marks = marksOf(info);
  // The experiment's worker links to each waiting line above the chat.
  const mine = place ? undefined : turnBoxOf(proposals.data?.proposals ?? [], agent);

  return (
    <section aria-label={name} className="flex min-h-0 flex-1 flex-col bg-surface">
      {/* Two rows: who it is, then its operations. */}
      <header className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-3 py-2">
        <span className="flex min-w-0 basis-full flex-col">
          <span className="flex flex-wrap items-center justify-between gap-x-1">
            <b className="text-heading">{name}</b>
            {below && (
              <Button
                size="small"
                variant="link"
                data-latest-answer=""
                onClick={() => below.scrollIntoView({ block: "start" })}
              >
                {t("work.latest")}
              </Button>
            )}
          </span>
          <span className="sr-only">{t(`agent.does.${agent}`)}</span>
          {(mine || marks.working) && (
            <span className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {/* The count is on the icon; here what it is working on. */}
              {marks.working ? t("side.state.working") : ""}
              {/* What waits is a decision, not a line of the talk: one press shows its line. */}
              {mine && (
                <Button variant="link" size="small" onClick={() => toLineOfBox(mine)}>
                  {t("side.state.see")}
                </Button>
              )}
            </span>
          )}
        </span>
        {/* Chats as in any chat app: a new one, the history. */}
        <Button
          size="small"
          disabled={creating}
          onClick={() => {
            setCreating(true);
            void act(async () => {
              const made = await api<{ id: number }>(`${base}/agents/${agent}/chats`, {
                body: {},
              });
              setChat(agent, made.id);
              setHistory(false);
            }).finally(() => setCreating(false));
          }}
        >
          {t("side.chat.new")}
        </Button>
        <Button size="small" aria-expanded={history} onClick={() => setHistory(!history)}>
          {historyWords(chats.data?.chats ?? [], chat)}
        </Button>
      </header>
      {history && (
        <ChatList
          chats={chats.data?.chats ?? []}
          current={chat}
          onOpen={(id) => {
            setChat(agent, id);
            setHistory(false);
          }}
          onDelete={(id) =>
            void act(async () => {
              await api(`${base}/agents/${agent}/chats/${id}`, { method: "DELETE" });
              if (id === chat) setChat(agent, null);
            }, t("side.chat.deleted"))
          }
        />
      )}
      <ol
        aria-label={t("work.conversation")}
        className="m-0 flex min-h-[160px] flex-1 list-none flex-col gap-2 overflow-y-auto px-3 py-2.5"
      >
        {/* What can be done here, shown first each time (not a line of the talk). */}
        <li className="rounded-md border border-dashed border-line px-2.5 py-1.5 text-body text-muted-foreground">
          {t(`agent.intro.${agent}`)}
        </li>
        {separate && (
          <li className="flex flex-col gap-1.5 rounded border border-line bg-sheet p-2">
            <b className="text-xs text-muted-foreground">{t("record.earlier")}</b>
            <ProposalReply
              key={separate.id}
              experimentId={separate.experiment_id}
              box={separate}
              chat={chat}
              numbered={numbered}
              onDecided={right.decided}
            />
          </li>
        )}
        {old.error && <li className="text-xs text-failed">{errorText(old.error)}</li>}
        {shownLines.map((event) => [
          event.id === firstUnread?.id && (
            <li
              key={`unread-${event.id}`}
              role="separator"
              className="flex items-center gap-2 text-xs font-semibold text-action"
            >
              <span className="h-px flex-1 bg-action" />
              {t("side.unreadFrom")}
              <span className="h-px flex-1 bg-action" />
            </li>
          ),
          <WorkEvent
            key={event.id}
            event={event}
            onSee={right.seeBox ?? toBox}
            boxOnRight={right.boxOnRight}
            showOnRight={right.shownOnRight(event)}
            reportLinks={right.reportLinks?.(event)}
            noteOnRight={event.kind === "note" ? (right.noteOnRight?.(event) ?? null) : null}
            onSeeNote={right.seeNote ? () => right.seeNote?.(event) : undefined}
            onAnswer={answer}
            onOther={other}
            boxOf={boxOf}
            nameOf={nameOf}
            onOpen={right.open}
            onGo={right.go}
            axes={axes}
            reply={(id, lineId) => {
              const box = boxOf(id);
              if (!box || firstLine.get(id) !== lineId) return null;
              return (
                <ProposalReply
                  key={id}
                  experimentId={box.experiment_id}
                  box={box}
                  chat={chat}
                  numbered={numbered}
                  onDecided={right.decided}
                />
              );
            }}
            onShow={right.seeShown}
            onHand={(e) =>
              void act(async () => {
                const handed = await api<{ experiment_id: string | null }>(
                  `${base}/agents/${agent}/handoffs`,
                  { body: { event_id: e.id } },
                );
                if (handed.experiment_id) right.go?.(handed.experiment_id);
              }, t("work.handoff.sent"))
            }
            onClose={(e) =>
              void act(() => api(`${base}/agents/${agent}/events/${e.id}/close`, { body: {} }))
            }
          />,
        ])}
        {answering && (
          <Answering
            since={asked}
            nowMs={nowMs}
            doing={doingWords(going.find((j) => j.state === "running"))}
            waiting={
              going[0] && !going.some((j) => j.state === "running") ? waitText(going[0]) : ""
            }
            onStop={
              going.length
                ? () =>
                    void act(
                      () =>
                        Promise.all(going.map((j) => api(`/v1/jobs/${j.id}/cancel`, { body: {} }))),
                      t("side.stopped"),
                    )
                : undefined
            }
          />
        )}
        {/* More than one waiting: each is in its own line; here the way to each. */}
        {waitingHere.length > 1 && (
          <li
            ref={choices}
            data-waiting-choices=""
            tabIndex={-1}
            className="flex flex-wrap items-center gap-x-2 rounded border border-line p-2 text-xs focus:outline-2 focus:outline-action"
          >
            <b>{t("reply.others", { count: waitingHere.length })}</b>
            {waitingHere.map((box) => (
              <Button
                key={box.id}
                variant="link"
                size="small"
                className="whitespace-normal text-left"
                onClick={() => toBox(box.id)}
              >
                {box.title}
              </Button>
            ))}
          </li>
        )}
        <li ref={end} aria-hidden />
      </ol>
      {moved && subject && pinned && (
        <div
          className="flex flex-wrap items-center gap-1.5 border-t border-line bg-selected px-3 py-1 text-xs"
          data-subject=""
        >
          <b>{t("change.subject")}</b>
          <Button
            variant="link"
            className="min-w-0 whitespace-normal text-left text-xs [overflow-wrap:anywhere]"
            onClick={() => right.seeShown?.(pinned)}
          >
            {rightWords(subject)}
          </Button>
          <Button
            variant="link"
            className="ml-auto text-xs"
            onClick={() => setSubject(looking?.showing ? looking : null)}
          >
            {t("change.release")}
          </Button>
        </div>
      )}
      <AskForm
        name={name}
        sending={sending}
        switching={switching}
        right={moved && pinned ? "" : scope}
        text={text}
        onText={setText}
        onSend={send}
      />
    </section>
  );
}

/** The answer going: for how long, what the worker is doing now, and stopping it where it is
 * seen. */
function Answering({
  since,
  nowMs,
  doing,
  waiting,
  onStop,
}: {
  since: string | null;
  nowMs: number;
  doing: { now: string | null; done: string | null };
  /** Why the answer has not begun, when it waits; empty while it goes. */
  waiting: string;
  onStop?: () => void;
}): ReactNode {
  return (
    <li className="flex flex-col gap-0.5 text-xs text-muted-foreground">
      <span className="flex items-center gap-1.5">
        <span className="size-3 animate-spin rounded-full border-2 border-processing border-t-transparent motion-reduce:animate-none" />
        {waiting || t("side.thinking")}
        {since && (
          <span className="tabular-nums">
            {t("side.thinking.seconds", { seconds: secondsSince(since, nowMs) })}
          </span>
        )}
        {onStop && (
          <Button variant="link" size="small" onClick={onStop}>
            {t("side.stop")}
          </Button>
        )}
      </span>
      {doing.now && <span className="pl-[18px]">{doing.now}</span>}
      {doing.done && <span className="pl-[18px]">{doing.done}</span>}
    </li>
  );
}
