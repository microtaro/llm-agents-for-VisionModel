import { usePlanHistory } from "@/lib/planVersions";
import { useScreenFocus } from "@/lib/screenFocus";
import {
  BookOpenText,
  ChevronRight,
  CircleSlash,
  FileText,
  MessageSquareText,
  PencilLine,
} from "lucide-react";
import { useState } from "react";
import type { Decision, ObjectSet, Plan, Proposal } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t, when } from "@/i18n";
import { TRAILS } from "@/lib/address";
import type { ProposalIndex } from "@/lib/decisionHistory";
import { errorText } from "@/lib/errorText";
import { changeText, milestones, planHeadline, type Milestone } from "@/lib/experimentHistory";
import {
  grouped,
  readHeadings,
  reference,
  suggested,
  type Group,
  type Headings,
  type ReportEvent,
} from "@/lib/reportGroups";
import { go } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { toLineOfBox } from "@/lib/viewState";
import { atReport, page, type Desk } from "@/lib/workspace";
import { DecisionHistory } from "./DecisionHistory";
import { ReportHeadings, rangeTitle } from "./ReportHeadings";
import { Thoughts } from "./Thoughts";
import { TrialBranches } from "./TrialBranches";
import { metricName } from "./TrialComparison";
import { ReadingSection } from "./ReadingSection";
import { muted, segment } from "./WorkSelection";

const line = "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1";
const link = "min-h-9 pointer-coarse:min-h-[44px] max-w-full whitespace-normal text-left";

function ReportSummary({ row, title }: { row: ReportEvent; title?: string }) {
  const { report, path, stopped } = row;
  const card = path?.card;
  return (
    <>
      <span className="line-clamp-2 group-open:line-clamp-none">
        {title && (
          <PencilLine
            className="mr-1 inline size-3.5 text-muted-foreground"
            aria-label={t("trailRead.mine")}
          />
        )}
        {title || report.title || suggested(row)}
      </span>
      <span className={line + " text-small tabular-nums"}>
        {report.trial != null && (
          <span>
            {t("trial.number", { number: report.trial })}{" "}
            {card?.base != null && (
              <span className="text-muted-foreground">{t("trailRead.base", { n: card.base })}</span>
            )}
          </span>
        )}
        {stopped && <span className="text-failed">{t("decision.kind.trial_stop")}</span>}
        {path && card && (
          <span className={card.mean == null ? "text-failed" : "text-muted-foreground"}>
            {card.mean == null || card.outcome === "other_scoring"
              ? t(`map.outcome.${card.outcome}`)
              : t("trailRead.score", {
                  name: metricName(path.metric),
                  mean: card.mean.toFixed(4),
                  n: card.scored,
                  total: card.runs,
                })}
          </span>
        )}
        {report.reasons.length > 0 && (
          <span className="font-semibold">
            {report.reasons.map((k) => t(`going.code.${k}`)).join(t("text.list"))}
          </span>
        )}
      </span>
    </>
  );
}

function RecordLink({
  id,
  type,
  record,
  title,
}: {
  id: string;
  type: "plan" | "proposal";
  record: number | string;
  title: string;
}) {
  return (
    <Button
      variant="link"
      className={link}
      onClick={() =>
        go({
          screen: "objects",
          experimentId: id,
          type,
          id: String(record),
          where: {},
          title,
        })
      }
    >
      {title}
    </Button>
  );
}

function Evidence({ row, id, title }: { row: Milestone; id: string; title?: string }) {
  const { version } = usePlanHistory();
  const report = row.kind === "report" ? row.report : undefined;
  const path = row.kind === "report" ? row.path : undefined;
  const plan = row.kind === "plan" ? row.plan.id : report?.plan_id;
  const trialPlan = path?.plan_id !== plan ? path?.plan_id : undefined;
  const box = row.kind === "report" ? path?.proposal : row.box;
  const reason = path?.proposal?.reason;
  const answer =
    report?.reading?.finding ?? (report?.title || path || title ? report?.message : null);
  return (
    <div className="flex min-w-0 flex-col gap-2 border-t border-line bg-sheet px-3 py-2.5 text-body">
      {row.kind === "plan" && row.changes.length > 0 && (
        <dl className="m-0 grid gap-2">
          {row.changes.map((change) => {
            const words = changeText(change);
            return (
              <div key={change.field} className="grid gap-x-3 @min-[36rem]:grid-cols-[9rem_1fr]">
                <dt className="font-semibold">{t(`plan.item.${change.field}`)}</dt>
                <dd className="m-0 min-w-0">
                  {words ? (
                    <>
                      <span className="text-muted-foreground">{words.a}</span>
                      {" → "}
                      {words.b}
                    </>
                  ) : (
                    t("trailRead.seePlan")
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {row.kind === "proposal" && row.box.decline_reason && (
        <p className="m-0">{t("reply.declineText", { text: row.box.decline_reason })}</p>
      )}
      {title && report?.title && <b>{report.title}</b>}
      {(title || report?.title) && report?.reading?.question && (
        <p className="m-0">{report.reading.question}</p>
      )}
      {(title || report?.title) && path && (
        <p className="m-0">{t("now.trial.aim", { aim: path.card.aim })}</p>
      )}
      {reason && (
        <div>
          <b>{t("trailRead.reason")}</b>
          <p className="m-0 whitespace-pre-wrap leading-relaxed">{reason}</p>
        </div>
      )}
      {answer && (
        <div>
          <b>{t(report?.reading ? "trailRead.finding" : "desk.answer")}</b>
          <p className="m-0 whitespace-pre-wrap leading-relaxed">{answer}</p>
        </div>
      )}
      {report?.against != null && <span>{t("trailRead.against", { n: report.against })}</span>}
      <div className={line}>
        {report && (
          <Button onClick={() => go(atReport(id, "report", report.number))} className={link}>
            {t("trailRead.open", { n: report.number })}
          </Button>
        )}
        {row.kind === "report" &&
          row.related.map((trial) => (
            <Button
              key={trial}
              variant="link"
              className={link}
              onClick={() => go(page(id, "experiment", { trial, report: row.report.number }))}
            >
              {t("trial.number", { number: trial })}
            </Button>
          ))}
        {trialPlan != null && (
          <RecordLink
            id={id}
            type="plan"
            record={trialPlan}
            title={t("trailRead.trialPlan", { id: trialPlan })}
          />
        )}
        {plan != null && (
          <RecordLink
            id={id}
            type="plan"
            record={plan}
            title={t(trialPlan != null ? "trailRead.reportPlan" : "versions.plan", {
              id: version(plan),
            })}
          />
        )}
        {box && <RecordLink id={id} type="proposal" record={box.id} title={t("record.proposal")} />}
        {!!box?.chat_id && (
          <Button variant="link" className={link} onClick={() => toLineOfBox(box)}>
            <MessageSquareText aria-hidden className="size-4" />
            {t("record.talk")}
          </Button>
        )}
      </div>
    </div>
  );
}

function MilestoneRow({ row, id, title }: { row: Milestone; id: string; title?: string }) {
  const { version } = usePlanHistory();
  const [expanded, setExpanded] = useState(false);
  const Icon = row.kind === "report" ? BookOpenText : row.kind === "plan" ? FileText : CircleSlash;
  const label =
    row.kind === "report"
      ? t("desk.reportNo", { number: row.report.number })
      : row.kind === "plan"
        ? t(`trailRead.${row.action}`)
        : t(`trailRead.${row.box.state}`);
  useScreenFocus(
    expanded
      ? {
          kind: "history",
          reference: row.key,
          title:
            label +
            " · " +
            (row.kind === "report"
              ? title || row.report.title || suggested(row)
              : row.kind === "plan"
                ? planHeadline(row, version)
                : row.box.title),
        }
      : undefined,
  );
  return (
    <li data-milestone={row.key} className="min-w-0 border-b border-line last:border-0">
      <details className="group" onToggle={(e) => setExpanded(e.currentTarget.open)}>
        <summary className="grid min-w-0 cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-3 hover:bg-hover @min-[42rem]:grid-cols-[10rem_1fr_auto]">
          <span className={line + " self-start @min-[42rem]:flex-col @min-[42rem]:items-start"}>
            <span className="inline-flex items-center gap-1.5 text-body font-semibold">
              <Icon aria-hidden className="size-4 text-muted-foreground" />
              {label}
            </span>
            <time className="text-small text-muted-foreground" dateTime={row.at}>
              {when(row.at)}
            </time>
          </span>
          <span className="col-start-1 flex min-w-0 flex-col gap-1 text-body @min-[42rem]:col-start-2">
            {row.kind === "report" ? (
              <ReportSummary row={row} title={title} />
            ) : (
              <span className="line-clamp-2 group-open:line-clamp-none">
                {row.kind === "plan" ? planHeadline(row, version) : row.box.title}
              </span>
            )}
          </span>
          <ChevronRight
            className="col-start-2 row-span-2 row-start-1 size-4 text-action group-open:rotate-90 @min-[42rem]:col-start-3 @min-[42rem]:row-span-1"
            aria-hidden
          />
        </summary>
        <Evidence row={row} id={id} title={title} />
      </details>
    </li>
  );
}

function Entry({
  item,
  id,
  saved,
}: {
  item: Group | Exclude<Milestone, ReportEvent>;
  id: string;
  saved: Headings;
}) {
  if (item.kind !== "group") return <MilestoneRow row={item} id={id} />;
  const [head] = item.reports;
  const title = saved[reference(head)]?.title;
  if (item.reports.length === 1) return <MilestoneRow row={head} id={id} title={title} />;
  const count = item.members.length - item.reports.length;
  return (
    <li className="min-w-0 border-b border-line last:border-0">
      <details className="group/chapter" data-report-group={head.report.number}>
        <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-1 px-3 py-3 text-body hover:bg-hover">
          <span className={line}>
            <span className="inline-flex items-center gap-1.5 font-semibold">
              <PencilLine
                className="size-4 text-muted-foreground"
                aria-label={t("trailRead.mine")}
              />
              {rangeTitle(item)}
            </span>
            {count > 0 && <span className={muted}>{t("trailRead.between", { count })}</span>}
          </span>
          <span className="col-start-1 line-clamp-2 group-open/chapter:line-clamp-none">
            {title || suggested(head)}
          </span>
          <ChevronRight
            className="col-start-2 row-span-2 row-start-1 size-4 text-action group-open/chapter:rotate-90"
            aria-hidden
          />
        </summary>
        <ol className="my-0 mr-0 ml-3 list-none border-l-2 border-line p-0">
          {item.members.map((row) => (
            <MilestoneRow key={row.key} row={row} id={id} />
          ))}
        </ol>
      </details>
    </li>
  );
}

function Records({ desk }: { desk: Desk }) {
  const experimentId = desk.route.experimentId;
  const proposals = useApi<{ proposals: Proposal[] }>(`/v1/experiments/${experimentId}/proposals`);
  return (
    <div className="mt-4 flex min-w-0 flex-col gap-5">
      <TrialBranches experimentId={experimentId} paths={desk.paths} trial={desk.trial} />
      <Thoughts experimentId={experimentId} proposals={proposals.data?.proposals ?? []} />
      <DecisionHistory experimentId={experimentId} />
    </div>
  );
}

export function ExperimentHistory({ desk }: { desk: Desk }) {
  return <History key={desk.route.experimentId} desk={desk} />;
}

function History({ desk }: { desk: Desk }) {
  const { experimentId: id, trail } = desk.route;
  const base = `/v1/experiments/${id}/objects`;
  const plans = useApi<ObjectSet<Plan>>(`${base}/plan?all=true`);
  const choices = useApi<ObjectSet<Decision>>(`${base}/decision`);
  const boxes = useApi<ObjectSet<ProposalIndex>>(`${base}/proposal?history=true`);
  const [stored, store] = useState(() => readHeadings(id));
  const [editing, edit] = useState(false);
  const saved = stored ?? {};
  const problem = plans.error ?? choices.error ?? boxes.error;
  const all =
    plans.data &&
    choices.data &&
    boxes.data &&
    !plans.previous &&
    !choices.previous &&
    !boxes.previous
      ? milestones(desk, plans.data.items, choices.data.items, boxes.data.items)
      : null;
  const reports = (all ?? []).filter((row) => row.kind === "report");
  const rows = grouped(
    (all ?? []).filter((row) => !trail || row.kind === trail),
    saved,
  );
  const limit = 8;
  return (
    <div className="@container flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]" data-trail="">
      <header className={line + " justify-between"}>
        <h2 className="m-0 text-title">{t(editing ? "trailRead.edit" : "trailRead.events")}</h2>
        {!editing && reports.length > 0 && (
          <Button className={link} variant="link" onClick={() => edit(true)} data-edit-headings="">
            <PencilLine className="size-4" aria-hidden />
            {t("trailRead.edit")}
          </Button>
        )}
      </header>
      {!stored && (
        <p role="alert" className="m-0 text-failed">
          {t("trailRead.readError")}
        </p>
      )}
      {editing ? (
        <ReportHeadings
          id={id}
          rows={reports}
          saved={saved}
          close={(next) => {
            if (next) store(next);
            edit(false);
          }}
        />
      ) : (
        <>
          <section className="flex min-w-0 flex-col gap-2">
            <div role="group" aria-label={t("trailRead.events")} className="flex flex-wrap gap-1">
              {[undefined, ...TRAILS].map((kind) => (
                <button
                  type="button"
                  key={kind ?? "all"}
                  className={segment + " min-h-10 pointer-coarse:min-h-[44px]"}
                  aria-pressed={trail === kind}
                  onClick={() => go({ ...desk.route, trail: kind })}
                >
                  {kind ? t(`trailRead.${kind}`) : t("desk.showAll")}
                </button>
              ))}
            </div>
            {problem ? (
              <p role="alert" className="text-failed">
                {errorText(problem)}
              </p>
            ) : !all ? (
              <p role="status" className={muted}>
                {t("desk.loading")}
              </p>
            ) : rows.length ? (
              <div
                key={trail ?? "all"}
                className="min-w-0 rounded-lg border border-line bg-surface"
              >
                <ol className="m-0 list-none p-0">
                  {rows.slice(0, limit).map((row) => (
                    <Entry key={row.key} item={row} id={id} saved={saved} />
                  ))}
                </ol>
                {rows.length > limit && (
                  <details className="border-t border-line">
                    <summary className="cursor-pointer px-3 py-3 text-body text-action">
                      {t("record.more", { count: rows.length - limit })}
                    </summary>
                    <ol start={limit + 1} className="m-0 list-none p-0">
                      {rows.slice(limit).map((row) => (
                        <Entry key={row.key} item={row} id={id} saved={saved} />
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            ) : (
              <p className={muted}>{t("trailRead.empty")}</p>
            )}
          </section>
          <ReadingSection title={t("trailRead.records")} lazy>
            <Records desk={desk} />
          </ReadingSection>
        </>
      )}
    </div>
  );
}
