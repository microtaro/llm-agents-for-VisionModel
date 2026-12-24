import { usePlanHistory } from "@/lib/planVersions";
// A chronological index of decisions and of the proposals that were not used.
// The actual links (trial, write of the plan, proposal, conversation) all carry ids.
import {
  ArrowRight,
  Check,
  CircleSlash,
  FileText,
  FlaskConical,
  MessageSquareText,
  Pause,
  Play,
  Undo2,
  X,
} from "lucide-react";
import { useState } from "react";
import type { Decision, ObjectSet, Plan, Proposal } from "@/api/types";
import { Button } from "@/components/ui/button";
import { has, t, when } from "@/i18n";
import { actorName } from "@/lib/actors";
import { decisionHistory, type HistoryRow, type ProposalIndex } from "@/lib/decisionHistory";
import { errorText } from "@/lib/errorText";
import { go, showPath } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { toLineOfBox } from "@/lib/viewState";
import { ProposalGrounds, ProposalViews } from "./ProposalGrounds";

const icons = {
  trial: FlaskConical,
  plan: FileText,
  trial_stop: Pause,
  start: Play,
  stop: Pause,
  adopt: Check,
  experiment: Play,
};
const note = "text-xs text-muted-foreground";
const line = "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1";
const plain = "whitespace-normal text-left text-small [overflow-wrap:anywhere]";

function OpenTalk({ box }: { box: ProposalIndex }) {
  if (!box.chat_id) return null;
  return (
    <Button size="small" variant="link" onClick={() => toLineOfBox(box)}>
      <MessageSquareText aria-hidden className="size-3.5" />
      {t("record.talk")}
    </Button>
  );
}

function Row({ experimentId, row }: { experimentId: string; row: HistoryRow }) {
  const { version } = usePlanHistory();
  const { decision: d, trial, plan, box, at } = row;
  const failed = box?.state === "failed";
  const Icon = failed ? X : d ? icons[d.kind] : box?.state === "withdrawn" ? Undo2 : CircleSlash;
  const kind = failed || !d ? t(`work.box.state.${box?.state}`) : t(`decision.kind.${d.kind}`);
  const who = d?.decided_by ?? box?.decided_by;
  const fields =
    d?.kind === "plan" && d.content.items && typeof d.content.items === "object"
      ? Object.keys(d.content.items)
      : [];
  const before = d?.kind === "trial" ? d.content.base : null;
  const number = (n: number) => (
    <Button size="small" variant="link" onClick={() => showPath(experimentId, n)}>
      {t("trial.number", { number: n })}
    </Button>
  );
  return (
    <li
      data-record={d?.id ?? box?.id}
      className="grid min-w-0 grid-cols-1 items-center gap-x-3 gap-y-1 border-b border-line px-3 py-2 text-small last:border-b-0 @min-[44rem]:grid-cols-[10rem_minmax(0,1fr)_auto]"
    >
      <div className={line}>
        <Icon
          aria-hidden
          className={`size-4 shrink-0 ${failed ? "text-failed" : d ? "text-muted-foreground" : "text-processing"}`}
        />
        <b className={failed ? "text-failed" : ""}>{kind}</b>
        <time dateTime={at} className={note}>
          {when(at)}
        </time>
      </div>
      <div className="flex min-w-0 flex-col items-start gap-0.5 [overflow-wrap:anywhere]">
        <div className={line}>
          {typeof before === "number" && (
            <>
              {number(before)}
              <ArrowRight className="size-3.5" aria-hidden />
            </>
          )}
          {trial !== undefined && number(trial)}
          {plan !== undefined && (
            <Button
              size="small"
              variant="link"
              onClick={() =>
                go({
                  screen: "objects",
                  experimentId,
                  type: "plan",
                  id: String(plan),
                  where: {},
                  title: t("versions.history"),
                })
              }
            >
              {t("versions.plan", { id: version(plan) })}
            </Button>
          )}
          {fields.length > 0 && (
            <span>
              {fields
                .map((k) => (has(`plan.item.${k}`) ? t(`plan.item.${k}`) : k))
                .join(t("text.list"))}
            </span>
          )}
        </div>
        {box && (
          <Button
            variant="link"
            size="small"
            className={plain}
            onClick={() =>
              go({
                screen: "objects",
                experimentId,
                type: "proposal",
                id: box.id,
                where: {},
                title: t("record.proposal"),
              })
            }
          >
            {box.title}
          </Button>
        )}
        {box?.decline_reason && (
          <span className="rounded bg-selected px-2 py-1 text-xs">
            {t("reply.declineText", { text: box.decline_reason })}
          </span>
        )}
      </div>
      <div className={`${line} @min-[44rem]:flex-col @min-[44rem]:items-end`}>
        {who && (
          <span className={note}>
            {!d
              ? actorName(who)
              : t(
                  d.proposal_id && d.decided_by !== d.requested_by
                    ? "decision.by.box"
                    : "decision.by.own",
                  { who: actorName(who), asked: actorName(d.requested_by) },
                )}
          </span>
        )}
        {box && <OpenTalk box={box} />}
      </div>
    </li>
  );
}

export function DecisionHistory({
  experimentId,
  decisions,
}: {
  experimentId: string;
  decisions?: Decision[];
}) {
  const base = `/v1/experiments/${experimentId}/objects`;
  const read = useApi<ObjectSet<Decision>>(decisions ? null : `${base}/decision`);
  const plans = useApi<ObjectSet<Plan>>(`${base}/plan?all=true`);
  const boxes = useApi<ObjectSet<ProposalIndex>>(`${base}/proposal?history=true`);
  const [more, expand] = useState(false);
  // If the worker named a subset of decisions, don't mix in other events.
  const choices = decisions ?? read.data?.items;
  const index = boxes.data?.items ?? [];
  const selected = decisions ? new Set(decisions.map((d) => d.proposal_id)) : null;
  const rows = decisionHistory(
    choices ?? [],
    plans.data?.items ?? [],
    selected ? index.filter((p) => selected.has(p.id)) : index,
  );
  const error = read.error ?? plans.error ?? boxes.error;
  const limit = 8;
  return (
    <section className="@container flex min-w-0 flex-col gap-2">
      {!decisions && <h2 className="m-0 text-heading">{t("record.history")}</h2>}
      {error && <p className="m-0 text-failed">{errorText(error)}</p>}
      {!error && choices && boxes.data && rows.length === 0 && (
        <p className={note}>{t("decision.list.none")}</p>
      )}
      <ol
        data-records=""
        className="m-0 flex min-w-0 list-none flex-col rounded border border-line bg-surface p-0"
      >
        {rows.slice(0, more ? undefined : limit).map((row) => (
          <Row key={row.decision?.id ?? row.box?.id} experimentId={experimentId} row={row} />
        ))}
      </ol>
      {rows.length > limit && (
        <Button className="self-start" size="small" variant="link" onClick={() => expand(!more)}>
          {more ? t("record.less") : t("record.more", { count: rows.length - limit })}
        </Button>
      )}
    </section>
  );
}

export function ProposalRecord({ box }: { box: Proposal }) {
  return (
    <section
      data-proposal-record={box.id}
      className="flex min-w-0 flex-col gap-2 rounded border border-line bg-surface p-3 text-small [overflow-wrap:anywhere]"
    >
      <div className={line}>
        <b className="rounded bg-sheet px-1.5 py-0.5">{t(`work.box.state.${box.state}`)}</b>
        <span className={note}>{when(box.created_at)}</span>
        <OpenTalk box={box} />
      </div>
      <h2 className="m-0 text-heading">{box.title}</h2>
      {box.state === "declined" && typeof box.outcome?.text === "string" && (
        <p className="m-0 w-fit rounded bg-selected px-2 py-1">
          {t("reply.declineText", { text: box.outcome.text })}
        </p>
      )}
      <ProposalViews box={box} />
      <details>
        <summary className="cursor-pointer text-action">{t("path.pending")}</summary>
        <p>{box.reason}</p>
        <ProposalGrounds box={box} />
      </details>
    </section>
  );
}
