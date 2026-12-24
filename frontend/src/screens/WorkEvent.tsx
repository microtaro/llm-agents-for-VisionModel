// One line of a worker's conversation (annotation's screens/WorkEvent.tsx), every worker's alike:
// the person's words (or a request handed from another worker) with what they were looking at,
// the worker's answer with its boxes, a question with its options as buttons, an offer to hand
// the request to the worker it is for, a place opened (the library's worker), the server's own
// line (a box decided, a request handed), or an answer that failed.
import type { ReactNode } from "react";
import { AnswerText } from "@/components/AnswerText";
import type { AgentEvent, AgentKey, Proposal, QuestionOption, Shown, TaskAxes } from "@/api/types";
import { Button } from "@/components/ui/button";
import { has, t, when } from "@/i18n";
import {
  lookingOf,
  optionPlanText,
  optionWords,
  questionText,
  rightWords,
  shownSubject,
  showLinkWords,
} from "@/lib/talk";
import { TABS } from "@/lib/route";
import { shownOf } from "@/lib/shown";
import { textOf } from "@/lib/values";
import { lookedOf } from "@/lib/figures";
import { planRows, priorPlan, usePlanHistory } from "@/lib/planVersions";
import { changeText } from "@/lib/experimentHistory";
import { noteText } from "@/lib/work";

export function WorkEvent({
  event,
  onSee,
  boxOnRight,
  showOnRight = false,
  reportLinks,
  response,
  noteOnRight = null,
  onSeeNote,
  onAnswer,
  onOther,
  onHand,
  onClose,
  boxOf,
  onShow,
  reply,
  nameOf,
  onOpen,
  onGo,
  axes = null,
}: {
  event: AgentEvent;
  /** Open a box on the right ("See proposal"); none where the right shows no box. */
  onSee?: (proposalId: string) => void;
  /** Whether the right shows a box already (its link says so, not pressed; definition 37.5). */
  boxOnRight?: (proposalId: string) => boolean;
  /** Whether the right shows what this line showed already. */
  showOnRight?: boolean;
  reportLinks?: ReactNode;
  response?: AgentEvent;
  /** A server's line's place on the right: whether it shows already; null: none. */
  noteOnRight?: boolean | null;
  onSeeNote?: () => void;
  /** Answer a question with one of its options (its number in the list). */
  onAnswer?: (event: AgentEvent, option: number) => void;
  /** "Other", after the options: written in the field. */
  onOther?: () => void;
  onHand: (event: AgentEvent) => void;
  onClose: (event: AgentEvent) => void;
  /** A box the line points at: waiting ones and decided ones are told apart. */
  boxOf?: (proposalId: string) => Proposal | undefined;
  /** Show the set the worker named on the right. */
  onShow?: (shown: Shown) => void;
  /** A proposal answered in the line; null: only a way to it. */
  reply?: (proposalId: string, lineId: number) => ReactNode;
  /** An experiment's name, null when there is none (the library's lines name experiments). */
  nameOf?: (experimentId: string) => string | null;
  /** Open the place an open line names (the library's worker). */
  onOpen?: (place: Record<string, unknown>) => void;
  /** Talk with the steward of an experiment a request was handed to. */
  onGo?: (experimentId: string) => void;
  /** The experiment's task's axes, which a looked figure's title says (none: the library's). */
  axes?: TaskAxes | null;
}) {
  // "See proposal" says whether the box waits for the person.
  const seeButton = (id: string) => {
    if (!onSee) return null;
    const box = boxOf?.(id);
    if (!box)
      return (
        <Button key={id} size="small" variant="link" onClick={() => onSee(id)}>
          {t("record.proposal")}
        </Button>
      );
    const state = box.state;
    const waiting = box.waiting;
    if (boxOnRight?.(id))
      return (
        <span key={id} className="text-xs text-muted-foreground">
          {t("side.box.on", { state: t(`work.box.state.${state ?? "open"}`) })}
        </span>
      );
    return (
      <Button
        key={id}
        size="small"
        variant={waiting ? "primary" : "link"}
        onClick={() => onSee(id)}
      >
        {t("side.box.see", { state: t(`work.box.state.${state ?? "open"}`) })}
      </Button>
    );
  };
  const data = event.data ?? {};
  const { plans, version } = usePlanHistory();
  const time = <span className="text-note text-muted-foreground">{when(event.created_at)}</span>;
  // An experiment the line names that is not there: said so, with no way into it.
  const named = textOf(data.experiment_id);
  const gone = Boolean(named && nameOf && nameOf(named) === null);
  const goneNote = <span className="text-xs text-muted-foreground">{t("lib.gone")}</span>;
  if (event.kind === "human") {
    // Handed over by another worker.
    const from = event.by.startsWith("agent:") ? (event.by.slice(6) as AgentKey) : null;
    const looked = lookingOf(event);
    const pinned = shownSubject(looked);
    return (
      <li data-line={event.id} className="flex flex-col items-end gap-0.5">
        {from && (
          <span className="text-note text-muted-foreground">
            {t("work.event.from", { agent: t(`agent.${from}`) })}
          </span>
        )}
        {looked && (
          <span className="text-note text-muted-foreground">
            {pinned && onShow ? (
              <Button
                variant="link"
                className="whitespace-normal text-left text-xs"
                onClick={() => onShow(pinned)}
              >
                {t("side.looking", { what: rightWords(looked) })}
              </Button>
            ) : (
              t("side.looking", { what: rightWords(looked) })
            )}
            {looked.came_from
              ? ` ${t("side.cameLine", { agent: t(`agent.${looked.came_from}`) })}`
              : ""}
          </span>
        )}
        <p className="m-0 max-w-[85%] whitespace-pre-wrap rounded-md bg-selected px-3 py-1.5 text-body [overflow-wrap:anywhere]">
          {event.text}
        </p>
        {time}
      </li>
    );
  }
  if (event.kind === "note") {
    const proposal = textOf(data.proposal_id);
    // A request handed to an experiment's worker: which experiment, and the way to talk there.
    const plan =
      data.kind === "plan" ? plans.find((p) => p.decision_id === data.decision_id) : undefined;
    const changes = plan && planRows(plan, priorPlan(plans, plan.id)).filter((r) => r.changed);
    const handedTo = data.note === "handed" ? named : "";
    const name = handedTo && nameOf ? nameOf(handedTo) : null;
    // A figure the worker looked at: the way to it on the right.
    const looked = lookedOf(event, axes);
    return (
      <li
        data-line={event.id}
        className="flex flex-wrap items-center gap-2 border-l-2 border-line pl-2 text-xs text-muted-foreground"
      >
        <span>
          {name
            ? t("lib.handed", { name, agent: t(`agent.${textOf(data.to_agent)}`) })
            : noteText(event, axes)}
        </span>
        {changes?.map((row) => {
          const values = changeText(row);
          return (
            <span key={row.field}>
              {t(`plan.item.${row.field}`)}{" "}
              {values && (
                <>
                  {values.a} → {values.b}
                </>
              )}
            </span>
          );
        })}
        {plan && onShow && (
          <Button
            variant="link"
            size="small"
            onClick={() =>
              onShow({
                type: "plan",
                id: String(plan.id),
                title: t("versions.plan", { id: version(plan.id) }),
                count: 1,
                where: {},
              })
            }
          >
            {t("versions.plan", { id: version(plan.id) })}
          </Button>
        )}
        {proposal && seeButton(proposal)}
        {noteOnRight === true && <span>{t("reply.onRight")}</span>}
        {noteOnRight === false && onSeeNote && (
          <Button variant="link" size="small" onClick={onSeeNote}>
            {t("reply.seeRight")}
          </Button>
        )}
        {looked && showOnRight && <span>{t("reply.onRight")}</span>}
        {looked && !showOnRight && onShow && (
          <Button variant="link" size="small" onClick={() => onShow(looked)}>
            {t("reply.seeRight")}
          </Button>
        )}
        {handedTo && gone && goneNote}
        {handedTo && !gone && onGo && (
          <Button variant="link" size="small" onClick={() => onGo(handedTo)}>
            {t("lib.talkThere")}
          </Button>
        )}
        {time}
      </li>
    );
  }
  if (event.kind === "failed") {
    return (
      <li
        data-line={event.id}
        className="flex flex-col gap-1 rounded-md border border-failed bg-surface px-3 py-2 text-body"
      >
        <span className="font-semibold text-failed">{t("work.event.failed")}</span>
        <span>
          {has(`error.${textOf(data.code)}`)
            ? t(`error.${textOf(data.code)}`, { seconds: Number(data.seconds) })
            : t("work.failedHint")}
        </span>
        {typeof data.retry_seconds === "number" && (
          <span>{t("work.retryLater", { seconds: data.retry_seconds })}</span>
        )}
        <details className="text-xs text-muted-foreground">
          <summary>{t("work.technical")}</summary>
          <span className="whitespace-pre-wrap">{event.text}</span>
        </details>
        {!event.closed_at && (
          <span>
            <Button size="small" onClick={() => onClose(event)}>
              {t("work.seen")}
            </Button>
          </span>
        )}
      </li>
    );
  }
  const options = Array.isArray(data.options) ? (data.options as QuestionOption[]) : [];
  const answered = (data.answered as { option?: number } | undefined)?.option;
  const proposals = Array.isArray(data.proposal_ids) ? data.proposal_ids.map(textOf) : [];
  const offer = event.kind === "handoff_offer" ? textOf(data.agent) : "";
  const shown = shownOf(event);
  return (
    <li
      data-line={event.id}
      className={`flex max-w-[92%] flex-col gap-1.5 rounded-md border px-3 py-2 text-body ${event.kind === "question" && onAnswer && !event.closed_at ? "border-processing bg-draft" : "border-line bg-surface"}`}
    >
      {event.kind === "question" && onAnswer && !event.closed_at && (
        <span className="text-xs font-semibold">{t("work.event.question")}</span>
      )}
      {event.kind === "ai" ? (
        <AnswerText text={event.text} />
      ) : (
        <p className="m-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
          {event.kind === "question" ? questionText(event) : event.text}
        </p>
      )}
      {/* The options, numbered (a number typed answers too); the one recommended first; then
        "other", written in the field. The chosen one stays marked, a question set aside cannot
        be answered. */}
      {event.kind === "question" && options.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-1 p-0">
          {options.map((option, index) => (
            <li key={index}>
              <Button
                size="small"
                variant={answered === index ? "primary" : undefined}
                disabled={!onAnswer || Boolean(event.closed_at)}
                data-choice={onAnswer ? index + 1 : undefined}
                aria-pressed={answered === index}
                className="h-auto w-full justify-start whitespace-normal py-1 text-left"
                onClick={() => onAnswer?.(event, index)}
              >
                {index + 1}. {optionWords(option)}
                {option.recommend && ` ${t("work.option.recommend")}`}
              </Button>
              {/* What choosing it writes in the plan, as the person's decision (A3, A5). */}
              {option.plan && (
                <span className="block pl-3 text-xs text-muted-foreground">
                  {t("work.option.writes", { what: optionPlanText(option.plan) })}
                </span>
              )}
            </li>
          ))}
          {!event.closed_at && onAnswer && onOther && (
            <li>
              <Button
                size="small"
                className="h-auto w-full justify-start whitespace-normal py-1 text-left"
                data-choice={options.length + 1}
                onClick={onOther}
              >
                {options.length + 1}. {t("work.option.other")}
              </Button>
            </li>
          )}
        </ol>
      )}
      {response && event.closed_at && answered == null && (
        <Button
          variant="link"
          size="small"
          className="h-auto whitespace-normal text-left"
          onClick={() =>
            document
              .querySelector(`[data-line="${response.id}"]`)
              ?.scrollIntoView({ block: "center" })
          }
        >
          {t("work.question.byText", { text: response.text.slice(0, 80) })}
        </Button>
      )}
      {/* Not answered: the question closes and its worker hears it. */}
      {event.kind === "question" && onAnswer && !event.closed_at && (
        <span>
          <Button size="small" variant="link" onClick={() => onClose(event)}>
            {t("work.question.unanswer")}
          </Button>
        </span>
      )}
      {event.kind === "question" && Boolean(data.stale) && (
        <span className="text-xs text-muted-foreground">{t("work.question.stale")}</span>
      )}
      {event.kind === "question" && Boolean(data.unanswered) && (
        <span className="text-xs text-muted-foreground">{t("work.question.unanswered")}</span>
      )}
      {proposals.length > 0 &&
        (reply ? (
          <div className="flex flex-col gap-1.5">
            {proposals.map((id) => reply(id, event.id) ?? seeButton(id))}
          </div>
        ) : (
          <span className="flex flex-wrap gap-1.5">{proposals.map(seeButton)}</span>
        ))}
      {reportLinks}
      {shown && onShow && showOnRight && (
        <span className="hidden text-xs text-muted-foreground min-[1000px]:inline">
          {t("side.show.on", { title: shown.title || t(`object.${shown.type}`) })}
        </span>
      )}
      {shown && onShow && (
        <span className={showOnRight ? "min-[1000px]:hidden" : undefined}>
          <Button
            size="small"
            variant="link"
            className="h-auto max-w-full whitespace-normal text-left"
            onClick={() => onShow(shown)}
          >
            {showLinkWords(shown)}
          </Button>
        </span>
      )}
      {/* A place the library's worker opens: its button; one not there said so. */}
      {event.kind === "open" && gone && goneNote}
      {event.kind === "open" && !gone && onOpen && (
        <span>
          <Button
            size="small"
            variant="primary"
            className="h-auto min-h-7 whitespace-normal py-1 text-left"
            onClick={() => onOpen(data)}
          >
            {placeWords(data, nameOf?.(named) ?? "")}
          </Button>
        </span>
      )}
      {/* Handed over: the server's line below says so (with the experiment it went to). */}
      {offer && !event.closed_at && gone && goneNote}
      {offer && !event.closed_at && !gone && (
        <span>
          <Button
            size="small"
            variant="primary"
            className="h-auto min-h-7 whitespace-normal py-1 text-left"
            onClick={() => onHand(event)}
          >
            {named && nameOf
              ? t("lib.handoff", { name: nameOf(named) ?? "", agent: t(`agent.${offer}`) })
              : t("work.handoff.do", { agent: t(`agent.${offer}`) })}
          </Button>
        </span>
      )}
      {time}
    </li>
  );
}

/** What an open line opens: an experiment's tab, or the experiment. */
function placeWords(place: Record<string, unknown>, name: string): string {
  const tab = TABS.find((each) => each === place.tab);
  return tab ? t("lib.openTab", { name, tab: t(`tab.${tab}`) }) : t("lib.open", { name });
}
