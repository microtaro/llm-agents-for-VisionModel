import { PaperReferences } from "./Papers";
import { Assessment } from "@/components/Assessment";
import { ConditionsBrief } from "./Conditions";
import { AnswerText } from "@/components/AnswerText";
import { openThought } from "./ProposalReview";
import { useState } from "react";
import {
  Check,
  ChevronRight,
  Circle,
  Eye,
  FlaskConical,
  Link2,
  Pause,
  Search,
  X,
} from "lucide-react";
import type { ObjectSet, Proposal, Thought, ThoughtSource, TrialCard } from "@/api/types";
import { t, when } from "@/i18n";
import { actorName } from "@/lib/actors";
import { errorText } from "@/lib/errorText";
import { go, showPath } from "@/lib/route";
import { thoughtLinks } from "@/lib/thoughtLinks";
import { useApi } from "@/lib/useApi";

const STATE_COLOR: Record<Thought["state"], string> = {
  open: "text-muted-foreground",
  testing: "text-processing-ink",
  supported: "text-annotated-ink",
  refuted: "text-failed",
  held: "text-muted-foreground",
};

function SourceLink({ experimentId, source }: { experimentId: string; source: ThoughtSource }) {
  const title = t("archive.number", { id: source.call });
  return (
    <button
      type="button"
      className="cursor-pointer text-action underline underline-offset-2"
      title={title}
      data-evidence-call={source.call}
      onClick={() =>
        go({
          screen: "objects",
          experimentId,
          type: "agent_call",
          id: null,
          where: { call: source.call },
          title,
        })
      }
    >
      {source.name === "trial_thresholds" && source.cutoff != null
        ? t("change.threshold", { score: source.cutoff })
        : t(`object.${source.type}`)}{" "}
      #{source.call}
    </button>
  );
}

/** Only a returned trial_path can attest to the checks in force before that trial. */
export function RecordedCheck({
  thought,
  trial,
  experimentId,
}: {
  thought: Thought;
  trial?: number;
  experimentId?: string;
}) {
  if (thought.state === "open" || thought.state === "testing") return null;
  const { readings } = thought;
  if (thought.assessment_issue === "no_linked_test" || thought.assessment_issue === "unknown")
    return null;
  if (!readings)
    return <span className="text-xs text-muted-foreground">{t("thought.unknownEvidence")}</span>;
  const tests = readings.tests.filter((n) => trial == null || trial === n);
  if (!tests.length)
    return <span className="text-xs text-muted-foreground">{t("thought.noLinked")}</span>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1 text-xs">
      {tests.map((n) => {
        const record = readings.sources.find((s) => s.trial === n && s.write != null);
        return (
          <span key={n} className="inline-flex flex-wrap items-center gap-1">
            {trial == null && <span>{t("trial.number", { number: n })}</span>}
            {!record?.checks?.length ? (
              <span className="text-muted-foreground">
                {t(record ? "thought.noChecks" : "thought.unseen")}
              </span>
            ) : (
              record.checks.map((c) => (
                <span
                  key={c.measure}
                  data-checked={c.state}
                  className={`rounded border border-line px-1 ${c.state === "met" ? "text-annotated-ink" : c.state === "outside" ? "text-failed" : "text-muted-foreground"}`}
                >
                  {t(`condition.${c.measure}`)} · {t(`condition.${c.state}`)}
                </span>
              ))
            )}
            {record && experimentId && <SourceLink source={record} experimentId={experimentId} />}
          </span>
        );
      })}
    </span>
  );
}

function Returned({ thought, experimentId }: { thought: Thought; experimentId?: string }) {
  if (!thought.readings || !experimentId || !thought.trials.length) return null;
  const sources = thought.readings.sources;
  if (!sources.length)
    return <span className="text-xs text-muted-foreground">{t("thought.noRead")}</span>;
  return (
    <details className="text-xs" data-reads={thought.id}>
      <summary className="cursor-pointer text-action" title={t("thought.returnedInfo")}>
        {t("thought.returned")} · {new Set(sources.map((s) => s.call)).size}
      </summary>
      {thought.trials.map((n) => (
        <div key={n} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-0.5">
          <span>{t("trial.number", { number: n })}</span>
          {sources.some((s) => s.trial === n) ? (
            sources
              .filter((s) => s.trial === n)
              .map((s) => <SourceLink experimentId={experimentId} source={s} key={s.call} />)
          ) : (
            <span className="text-muted-foreground">{t("thought.noRead")}</span>
          )}
        </div>
      ))}
    </details>
  );
}

function Body({ thought, experimentId }: { thought: Thought; experimentId?: string }) {
  const candidate = thought.candidate;
  const curve = candidate?.curve;
  return (
    <div className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
      <PaperReferences experimentId={experimentId} thought={thought} />
      {candidate && (
        <div
          data-candidate=""
          className="mb-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 rounded border border-line bg-sheet p-2 text-small"
        >
          {(["aim", "change", "risk", "criterion"] as const).map((k) => (
            <div key={k} className="contents">
              <b className="text-xs text-muted-foreground">{t(`review.${k}`)}</b>
              <span>{candidate[k]}</span>
            </div>
          ))}
          {!!candidate.checks?.length && <ConditionsBrief checks={candidate.checks} />}
          {curve && (
            <>
              <b className="text-xs text-muted-foreground">{t(`review.series.${curve.series}`)}</b>
              <button
                type="button"
                disabled={!experimentId}
                className="cursor-pointer text-left text-xs text-action underline"
                onClick={() => experimentId && openThought(experimentId, thought)}
              >
                {t("review.span", {
                  trial: curve.trial,
                  start: curve.start_step,
                  end: curve.end_step,
                })}{" "}
                {curve.seed != null && <> · {t("learn.seed", { seed: curve.seed })}</>} · #
                {curve.call}
              </button>
            </>
          )}
        </div>
      )}
      <span>{thought.hypothesis}</span>
      <RecordedCheck thought={thought} experimentId={experimentId} />
      <div className="text-xs text-muted-foreground">
        <AnswerText text={t("thought.check", { check: thought.check })} />
      </div>
      {thought.result && (
        <div className="text-xs">
          <AnswerText text={t("thought.result", { result: thought.result })} />
        </div>
      )}
      {thought.trials.length > 0 && (
        <span className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {t("thought.read")}
          {thought.trials.map((n) =>
            experimentId ? (
              <button
                key={n}
                type="button"
                className="cursor-pointer bg-transparent text-action underline underline-offset-2"
                onClick={() => showPath(experimentId, n)}
              >
                {t("trial.number", { number: n })}
              </button>
            ) : (
              <span key={n}>{t("trial.number", { number: n })}</span>
            ),
          )}
        </span>
      )}
      <Returned thought={thought} experimentId={experimentId} />
    </div>
  );
}

function History({ experimentId, number }: { experimentId: string; number: number }) {
  const found = useApi<ObjectSet<Thought>>(
    `/v1/experiments/${experimentId}/objects/thought?all=true&number=${number}`,
  );
  if (found.error) return <p className="m-0 text-failed">{errorText(found.error)}</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-1.5 border-l-2 border-line py-0 pl-3">
      {(found.data?.items ?? []).slice(1).map((earlier) => (
        <li key={earlier.id} className="flex flex-col gap-0.5 text-small">
          <span className="text-xs text-muted-foreground">
            <Assessment thought={earlier} /> · {actorName(earlier.written_by)} ·{" "}
            {when(earlier.written_at)}
          </span>
          <Body thought={earlier} experimentId={experimentId} />
        </li>
      ))}
    </ol>
  );
}

function Item({
  experimentId,
  thought,
  compact,
}: {
  experimentId?: string;
  thought: Thought;
  compact: boolean;
}) {
  const [open, setOpen] = useState(false);
  const earlier = (thought.writes ?? 1) - 1;
  return (
    <li className="flex flex-col gap-1 rounded-md border border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <b>{t("thought.number", { number: thought.number })}</b>
        <span className={`text-xs font-semibold ${STATE_COLOR[thought.state]}`}>
          <Assessment thought={thought} />
        </span>
        <span className="text-xs text-muted-foreground">
          {actorName(thought.written_by)} · {when(thought.written_at)}
        </span>
        {experimentId && earlier > 0 && (
          <button
            type="button"
            className="ml-auto cursor-pointer bg-transparent p-0 text-xs text-action underline underline-offset-2"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {t(open ? "thought.history.hide" : "thought.history.show", { count: earlier })}
          </button>
        )}
      </div>
      {compact ? (
        <details>
          <summary className="cursor-pointer text-small text-action [overflow-wrap:anywhere]">
            <span className="inline-block max-w-[90%] truncate align-middle">
              {thought.hypothesis}
            </span>
          </summary>
          <Body thought={thought} experimentId={experimentId} />
        </details>
      ) : (
        <Body thought={thought} experimentId={experimentId} />
      )}
      {open && experimentId && <History experimentId={experimentId} number={thought.number} />}
    </li>
  );
}

/** The thoughts given (a set a worker showed, a trial's note), each as it is now. */
export function ThoughtList({
  thoughts,
  experimentId,
}: {
  thoughts: Thought[];
  /** The experiment, to open each one's earlier writes; none: they are not opened. */
  experimentId?: string;
}) {
  if (!thoughts.length) return <p className="m-0 text-muted-foreground">{t("thought.none")}</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {thoughts.map((thought) => (
        <Item
          key={thought.id}
          experimentId={experimentId}
          thought={thought}
          compact={thoughts.length > 1}
        />
      ))}
    </ul>
  );
}

const marks = { supported: Check, refuted: X, held: Pause, testing: Search, open: Circle };
type State = Thought["state"];

function StateLabel({ state }: { state: State }) {
  const Icon = marks[state];
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold ${STATE_COLOR[state]}`}
      title={t(`thought.state.${state}`)}
    >
      <Icon className="size-3.5" aria-hidden />
      {t(`thought.short.${state}`)}
    </span>
  );
}

/** Columns are trial numbers. A trial can test an idea, later be cited by it, or both.
 * The program and every hypothesis have their own address in the conversation. */
export function Thoughts({
  experimentId,
  proposals,
}: {
  experimentId: string;
  proposals: Proposal[];
}) {
  const found = useApi<ObjectSet<Thought>>(`/v1/experiments/${experimentId}/objects/thought`);
  const cards = useApi<ObjectSet<TrialCard>>(`/v1/experiments/${experimentId}/objects/trial_card`);
  const { rows, columns } = thoughtLinks(
    found.data?.items ?? [],
    cards.data?.items ?? [],
    proposals,
  );
  const [filter, setFilter] = useState<State | null>(null);
  const states = Object.keys(marks) as State[];
  const available = states.filter((s) => rows.some((r) => r.thought.state === s));
  const current = filter && available.includes(filter) ? filter : null;
  return (
    <section
      data-thoughts=""
      className="@container flex min-w-0 flex-col gap-2"
      aria-label={t("thought.grid")}
    >
      <header className="flex flex-wrap items-center gap-3">
        <h2 className="m-0 text-heading">{t("branches.current")}</h2>
        {available.length > 1 && (
          <div className="flex flex-wrap gap-1">
            {[null, ...available].map((s) => (
              <button
                type="button"
                key={s ?? "all"}
                aria-pressed={s === current}
                onClick={() => setFilter(s)}
                className="flex cursor-pointer items-center gap-1.5 rounded border border-line bg-sheet px-2 py-1 text-xs hover:border-action aria-pressed:border-action aria-pressed:bg-selected"
              >
                {s ? <StateLabel state={s} /> : t("thought.linkAll")}
                <b>{s ? rows.filter((r) => r.thought.state === s).length : rows.length}</b>
              </button>
            ))}
          </div>
        )}
        {columns.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <Link2 aria-hidden className="size-4 text-muted-foreground" /> {t("thought.legendRead")}
            <Eye aria-hidden className="size-4 text-action" /> {t("thought.received")}
            <FlaskConical aria-hidden className="ml-2 size-4 text-action" />
            {t("thought.legendTest")}
          </div>
        )}
      </header>
      {found.error && <p className="m-0 text-failed">{errorText(found.error)}</p>}
      {cards.error && <p className="m-0 text-failed">{errorText(cards.error)}</p>}
      {found.data && !rows.length && (
        <span className="text-muted-foreground">{t("thought.none")}</span>
      )}
      {rows.length > 0 && (
        <div className="max-h-[59vh] overflow-auto rounded border border-line bg-surface">
          <table className="w-full border-separate border-spacing-0 text-small">
            <thead className="sticky top-0 z-20">
              <tr>
                <th scope="col" className="sticky left-0 bg-sheet px-2 py-1 text-left font-normal">
                  {t("object.thought")}
                </th>
                {columns.map((number) => (
                  <th
                    scope="col"
                    key={number}
                    className="whitespace-nowrap bg-sheet px-1 py-1 font-normal"
                  >
                    <button
                      className="cursor-pointer text-action hover:underline"
                      onClick={() => showPath(experimentId, number)}
                    >
                      {t("trial.number", { number })}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows
                .filter((r) => !current || r.thought.state === current)
                .map(({ thought, links, plans }) => (
                  <tr key={thought.id} data-thought={thought.number} className="group">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 w-full border-t border-line bg-surface p-1 text-left font-normal group-hover:bg-hover"
                    >
                      <div className="flex min-w-44 max-w-[65cqw] flex-wrap items-center gap-x-1 gap-y-0.5">
                        <button
                          type="button"
                          className="flex min-w-0 flex-1 basis-48 cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-selected"
                          title={thought.hypothesis}
                          onClick={() =>
                            go({
                              screen: "objects",
                              type: "thought",
                              experimentId,
                              id: null,
                              where: { number: thought.number },
                              title: t("thought.number", { number: thought.number }),
                            })
                          }
                        >
                          <span className="flex shrink-0 flex-col gap-0.5 @min-[36rem]:w-24">
                            <b>{t("thought.number", { number: thought.number })}</b>
                            {thought.assessment_issue ? (
                              <span className="text-xs">
                                <Assessment thought={thought} compact />
                              </span>
                            ) : (
                              <StateLabel state={thought.state} />
                            )}
                          </span>
                          <span className="line-clamp-2 min-w-0 flex-1 [overflow-wrap:anywhere]">
                            {thought.hypothesis}
                          </span>
                          <ChevronRight aria-hidden className="size-4 shrink-0 text-action" />
                        </button>
                        <RecordedCheck thought={thought} />
                        {plans.map((p) => (
                          <button
                            type="button"
                            key={p.id}
                            title={p.title}
                            onClick={() =>
                              go({
                                screen: "objects",
                                type: "figure",
                                experimentId,
                                id: null,
                                where: { name: "trial_program", proposal: p.id },
                                title: t("edit.proposal"),
                              })
                            }
                            className="cursor-pointer rounded border border-action bg-selected px-2 py-1 text-xs text-action"
                          >
                            {t("thought.pending")} ›
                          </button>
                        ))}
                      </div>
                    </th>
                    {links.map(({ trial, test, read }) => {
                      const received = thought.readings?.sources.some((s) => s.trial === trial);
                      const title = t(
                        read && test
                          ? "thought.linkBoth"
                          : read
                            ? "thought.legendRead"
                            : "thought.legendTest",
                      );
                      return (
                        <td
                          key={trial}
                          className="border-t border-line p-1 text-center group-hover:bg-hover"
                        >
                          {test || read ? (
                            <button
                              type="button"
                              title={title}
                              aria-label={`${t("trial.number", { number: trial })} · ${title}`}
                              className={`inline-flex h-9 w-14 cursor-pointer items-center justify-center gap-0.5 rounded border hover:border-action ${test ? "border-action/30 bg-selected" : "border-line bg-sheet"}`}
                              onClick={() => showPath(experimentId, trial)}
                            >
                              {read &&
                                (received ? (
                                  <Eye
                                    className="size-4 text-action"
                                    aria-label={t("thought.received")}
                                  />
                                ) : (
                                  <Link2 className="size-4 text-muted-foreground" aria-hidden />
                                ))}
                              {test && <FlaskConical className="size-4 text-action" aria-hidden />}
                            </button>
                          ) : (
                            <span className="text-muted-foreground">·</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
