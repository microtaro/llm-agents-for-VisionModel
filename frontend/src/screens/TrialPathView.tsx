import { usePlanHistory } from "@/lib/planVersions";
import { PaperReferences } from "./Papers";
// The links behind one comparison. Read the worker's words at proposal time separately
// from the measured result and the conclusions written after it (definition 21).
import { type ReactNode, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { ObjectSet, PathProposal, TrialPath, TrialUse } from "@/api/types";
import { Button } from "@/components/ui/button";
import { AnswerText } from "@/components/AnswerText";
import { t, when } from "@/i18n";
import { actorName } from "@/lib/actors";
import {
  differencePositions,
  sampleText,
  signed,
  linesText,
  modelText,
  outsideText,
  planChangedText,
  usageBadges,
} from "@/lib/cards";
import { errorText } from "@/lib/errorText";
import { comparisonRoute, effectRows } from "@/lib/comparison";
import { go, showPath } from "@/lib/route";
import { thresholdsRoute } from "@/lib/thresholds";
import { Conditions } from "./Conditions";
import { LearningPreview } from "./TrialLearning";
import { useApi } from "@/lib/useApi";
import { toLineOfBox } from "@/lib/viewState";
import { selectionRoute, type ExpectedRow } from "@/lib/imageChanges";
import { ChangePreview, type Preview } from "./ImageChanges";
import { NetworkSummary } from "./NetworkView";
import { ArchiveLink, GroundLinks } from "./ProposalGrounds";
import { NextIdeas, openProposal } from "./ProposalReview";
import { Assessment } from "@/components/Assessment";
import { RecordedCheck, ThoughtList } from "./Thoughts";
import { metricName } from "./TrialComparison";

const link = "whitespace-normal px-0 text-left text-small [overflow-wrap:anywhere]";
const summary = "cursor-pointer text-small text-action";
const note = "text-xs text-muted-foreground";

function TrialLinks({
  experimentId,
  numbers,
  current,
}: {
  experimentId: string;
  numbers: number[];
  current?: number;
}) {
  return numbers.map((number) =>
    number === current ? (
      <b key={number}>{t("trial.number", { number })}</b>
    ) : (
      <Button
        key={number}
        variant="link"
        className={link}
        onClick={() => showPath(experimentId, number)}
      >
        {t("trial.number", { number })}
      </Button>
    ),
  );
}

function Grounds({ box }: { box: PathProposal }) {
  if (!box.grounds?.length) return null;
  return (
    <details>
      <summary className={summary}>{t("path.grounds", { count: box.grounds.length })}</summary>
      <GroundLinks experimentId={box.experiment_id} grounds={box.grounds} />
    </details>
  );
}

function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5 rounded-md border border-line bg-surface px-3 py-2">
      <h4 className="m-0 text-small font-semibold">{title}</h4>
      {children}
    </section>
  );
}

/** Refer to the very same rows as the full figure. Never fetch every trial's images. */
function ExpectedChanges({
  experimentId,
  trial,
  count,
}: {
  experimentId: string;
  trial: number;
  count: number;
}) {
  const found = useApi<ObjectSet<{ images?: ExpectedRow[]; missing?: string }>>(
    `/v1/experiments/${experimentId}/objects/figure?name=trial_expected&trial=${trial}`,
  );
  const figure = found.previous ? null : found.data?.items[0];
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="link"
        className={link}
        onClick={() =>
          go({
            screen: "objects",
            experimentId,
            type: "figure",
            id: null,
            where: { name: "trial_expected", trial },
            title: t("figure.trial_expected"),
          })
        }
      >
        {t("path.examples", { count })}
      </Button>
      {found.error && <span className="text-failed">{errorText(found.error)}</span>}
      {figure?.missing && <span className={note}>{t(`missing.${figure.missing}`)}</span>}
      {figure?.images && (
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs tabular-nums">
          <span className="text-muted-foreground">{t("path.photoError")}</span>
          {figure.images.map((row) => (
            <span
              key={row.sha}
              title={row.change}
              className={
                row.came === "fewer"
                  ? "text-annotated-ink"
                  : row.came === "more"
                    ? "text-failed"
                    : ""
              }
            >
              {row.base?.errors ?? "—"} → {row.trial?.errors ?? "—"}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Evidence({ experimentId, path }: { experimentId: string; path: TrialPath }) {
  const { proposal, sources } = path;
  return (
    <Step title={t("path.before")}>
      {sources.length > 0 && (
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={note}>{t("path.read")}</span>
          <TrialLinks experimentId={experimentId} numbers={sources.map((s) => s.trial)} />
        </div>
      )}
      <span>{proposal?.reason || t("path.noReason")}</span>
      {proposal && <Grounds box={proposal} />}
      {proposal && <ArchiveLink experimentId={experimentId} proposal={proposal.id} />}
    </Step>
  );
}

function Change({ experimentId, path }: { experimentId: string; path: TrialPath }) {
  const { card, before, proposal, trial } = path;
  const outside = outsideText(card);
  const changed = planChangedText(card);
  return (
    <Step title={t("path.change")}>
      <div className="flex flex-wrap items-baseline gap-x-2">
        {card.base === null ? (
          <span className={note}>{t("path.first")}</span>
        ) : (
          <>
            <span className={note}>{t("path.base")}</span>
            <TrialLinks experimentId={experimentId} numbers={[card.base]} />
            <span aria-hidden>→</span>
            <b>{t("trial.number", { number: trial })}</b>
          </>
        )}
      </div>
      <span>{card.aim}</span>
      {outside && <b className="text-failed">{outside}</b>}
      {changed && <span className={note}>{changed}</span>}
      {proposal && proposal.changed_fields.length > 0 && (
        <span className={note}>{t("path.changed", { count: proposal.changed_fields.length })}</span>
      )}
      <div>
        <Button
          variant="link"
          className={link}
          onClick={() =>
            go({
              screen: "objects",
              experimentId,
              type: "figure",
              id: null,
              where: { name: "trial_program", trial },
              title: t("figure.trial_program"),
            })
          }
        >
          {t(card.base === null ? "path.programFirst" : "path.program")}
        </Button>
      </div>
      <details>
        <summary className={summary}>{t("path.expect")}</summary>
        <div className="mt-1 flex flex-col gap-1.5">
          {before ? (
            <>
              <b>
                {t(proposal ? "path.hypothesis" : "path.atTrial")} ·{" "}
                {t("thought.number", { number: before.number })}
              </b>
              <span>{before.hypothesis}</span>
              <PaperReferences experimentId={experimentId} thought={before} />
              <b>{t("path.verification")}</b>
              <span>{before.check}</span>
            </>
          ) : (
            <span className={note}>{t("path.noBefore")}</span>
          )}
          {proposal?.expectation && (
            <span>{t("proposal.expectation", { text: proposal.expectation })}</span>
          )}
        </div>
      </details>
    </Step>
  );
}

function Outcome({ experimentId, path }: { experimentId: string; path: TrialPath }) {
  const { card, metric, trial, before } = path;
  const interval = card.interval95;
  return (
    <Step title={t("path.result")}>
      <div className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
        <span className={note}>{metricName(metric)}</span>
        {card.base_mean !== null && <span>{card.base_mean.toFixed(4)} →</span>}
        <b className="text-heading">{card.mean?.toFixed(4) ?? t("path.noScore")}</b>
        {card.diff !== null && (
          <b
            className={
              card.outcome === "better"
                ? "text-annotated-ink"
                : card.outcome === "worse"
                  ? "text-failed"
                  : ""
            }
          >
            {t("path.diff", { value: signed(card.diff) })}
          </b>
        )}
      </div>
      {card.expected && (
        <span>
          {t(`map.expected.${card.expected}`)}
          {card.verdict && (
            <>
              {" "}
              → <b>{t(`card.verdict.${card.verdict}`)}</b>
            </>
          )}
        </span>
      )}
      {before?.expected != null && (
        <span className={note}>{t("path.expectedMean", { value: before.expected })}</span>
      )}
      {(card.diff === null || !card.verdict) && <span>{t(`map.outcome.${card.outcome}`)}</span>}
      {interval && (
        <span className={note}>
          {t("path.interval", { lo: signed(interval[0]), hi: signed(interval[1]) })}
        </span>
      )}
      {card.scored > 0 && (card.scored === 1 || card.base_scored === 1) && (
        <span className={note}>{t("path.oneRun")}</span>
      )}
      {card.expected_images > 0 && (
        <ExpectedChanges experimentId={experimentId} trial={trial} count={card.expected_images} />
      )}
      {interval && card.base !== null && card.base_scored !== null && (
        <details>
          <summary className={summary}>{t("path.proof")}</summary>
          <p className="m-0 mt-1">
            {t("path.scoredBoth", { base: card.base_scored, trial: card.scored })}{" "}
            {sampleText(card.scored, card.base_scored)}
          </p>
          <Button
            variant="link"
            className={link}
            onClick={() => go(comparisonRoute(experimentId, trial, card.base!))}
          >
            {t("path.compare")}
          </Button>
        </details>
      )}
    </Step>
  );
}

function Next({
  experimentId,
  trial,
  use,
}: {
  experimentId: string;
  trial: number;
  use: TrialUse;
}) {
  const { proposal, decision } = use;
  return (
    <div
      className={`flex min-w-0 flex-col gap-1 border-l-2 pl-3 ${proposal?.waiting ? "border-action" : "border-line"}`}
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        {proposal && (
          <span className={proposal.waiting ? "font-semibold text-action" : note}>
            {t(`work.box.state.${proposal.state}`)}
          </span>
        )}
        {use.trial !== null && (
          <Button
            variant="link"
            className={link}
            onClick={() => showPath(experimentId, use.trial!)}
          >
            {t("path.toTrial", { number: use.trial })}
          </Button>
        )}
        {proposal?.title && <b>{proposal.title}</b>}
        {decision && !use.trial && (
          <span>
            {actorName(decision.decided_by)} · {t(`decision.kind.${decision.kind}`)}
          </span>
        )}
        {proposal?.waiting && (
          <Button className="ml-auto" size="small" onClick={() => toLineOfBox(proposal)}>
            {t("path.toDecision")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-4">
        {use.sources.length > 0 && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className={note}>{t("path.read")}</span>
            <TrialLinks experimentId={experimentId} current={trial} numbers={use.sources} />
          </div>
        )}
        {use.base !== null && (
          <div className="flex items-baseline gap-x-2">
            <span className={note}>{t("path.base")}</span>
            <TrialLinks experimentId={experimentId} current={trial} numbers={[use.base]} />
          </div>
        )}
        {use.target !== null && (
          <div className="flex items-baseline gap-x-2">
            <span className={note}>{t("path.target")}</span>
            <TrialLinks experimentId={experimentId} current={trial} numbers={[use.target]} />
          </div>
        )}
        {proposal && <Grounds box={proposal} />}
      </div>
      {proposal && <span>{proposal.reason}</span>}
      {proposal?.decline_reason && (
        <span className="font-semibold">
          {t("reply.declineText", { text: proposal.decline_reason })}
        </span>
      )}
    </div>
  );
}

function Uses({ experimentId, path }: { experimentId: string; path: TrialPath }) {
  const rows = [...path.uses]
    .reverse()
    .sort((a, b) => Number(!!b.proposal?.waiting) - Number(!!a.proposal?.waiting));
  const row = (use: TrialUse) => (
    <Next
      key={use.proposal?.id ?? use.decision?.id}
      experimentId={experimentId}
      trial={path.trial}
      use={use}
    />
  );
  return (
    <section data-uses="" className="flex flex-col gap-1.5">
      <h4 className="m-0 text-small font-semibold">{t("path.next")}</h4>
      {rows[0] ? row(rows[0]) : <span className={note}>{t("path.noUse")}</span>}
      {rows.length > 1 && (
        <details>
          <summary className={summary}>{t("path.otherUses", { count: rows.length - 1 })}</summary>
          <div className="mt-2 flex flex-col gap-2">{rows.slice(1).map(row)}</div>
        </details>
      )}
      {path.read_by.length > 0 && (
        <details>
          <summary className={summary}>{t("path.readers", { count: path.read_by.length })}</summary>
          <p className={note}>{t("path.readersHelp")}</p>
          <ThoughtList thoughts={path.read_by} experimentId={experimentId} />
        </details>
      )}
    </section>
  );
}

function Delta({ path }: { path: TrialPath }) {
  const { card, metric } = path;
  if (card.diff === null || !card.interval95)
    return <span className="text-muted-foreground">{t(`map.outcome.${card.outcome}`)}</span>;
  const { left, width, point } = differencePositions(card.diff, card.interval95);
  const label = t("path.interval", {
    lo: signed(card.interval95[0]),
    hi: signed(card.interval95[1]),
  });
  const tone =
    card.outcome === "better"
      ? "text-annotated-ink"
      : card.outcome === "worse"
        ? "text-failed"
        : "text-muted-foreground";
  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small tabular-nums"
      data-delta=""
    >
      <span>{metricName(metric)}</span>
      <b>{signed(card.diff)}</b>
      <span
        className={`relative block h-5 w-24 ${tone}`}
        role="img"
        aria-label={label}
        title={label}
      >
        <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
        <span className="absolute inset-y-0 left-1/2 border-l border-dashed border-current" />
        <span
          className="absolute top-1/2 h-1 -translate-y-1/2 rounded-full bg-current opacity-60"
          style={{ left: `${left}%`, width: `${width}%` }}
        />
        <span
          className="absolute top-1/2 size-2.5 -translate-1/2 rounded-full border border-surface bg-current"
          style={{ left: `${point}%` }}
        />
      </span>
      <b className={tone}>{t(`summary.${card.outcome === "within" ? "unknown" : card.outcome}`)}</b>
    </div>
  );
}

function Links({ path, experimentId }: { path: TrialPath; experimentId: string }) {
  const { card, sources, trial, uses } = path;
  const read = sources.map((s) => s.trial).filter((n) => n !== card.base);
  const next = uses.flatMap((u) => (u.trial === null ? [] : [u.trial]));
  const pending = uses.filter((u) => u.proposal?.waiting && u.proposal.tool !== "trial_run");
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-links="">
      {read.length > 0 && (
        <>
          <span className={note}>{t("summary.read")}</span>
          <TrialLinks experimentId={experimentId} numbers={read} />
        </>
      )}
      {card.base !== null && (
        <>
          <span className={note}>{t("summary.base")}</span>
          <TrialLinks experimentId={experimentId} numbers={[card.base]} />
        </>
      )}
      {(read.length > 0 || card.base !== null) && (
        <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
      )}
      <b className="rounded bg-selected px-2 py-1 text-small text-action">
        {t("trial.number", { number: trial })}
      </b>
      {next.length > 0 && (
        <>
          <ArrowRight aria-hidden className="size-4 text-muted-foreground" />
          <span className={note}>{t("summary.next")}</span>
          <TrialLinks experimentId={experimentId} numbers={next} />
        </>
      )}
      {pending.map(
        ({ proposal: p }) =>
          p && (
            <span className="inline-flex items-center gap-1 text-action" key={p.id}>
              <ArrowRight aria-hidden className="size-4" />
              <Button
                variant="link"
                className="text-xs"
                title={p.title}
                onClick={() => toLineOfBox(p)}
              >
                {p.tool === "trial_adopt" && p.target
                  ? t("summary.adoption", { trial: p.target })
                  : t("summary.waiting")}
              </Button>
            </span>
          ),
      )}
    </div>
  );
}

function EffectCounts({ path, experimentId }: { path: TrialPath; experimentId: string }) {
  const effects = path.paired_effects;
  if (!effects?.rows.length) return null;
  const { seeds, classes, kind, count_score, trial, base } = effects;
  const rows = effectRows(effects);
  return (
    <div
      className="min-w-0 rounded-md border border-line bg-surface px-2 py-1.5 text-xs tabular-nums"
      data-effects={kind}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <b>{t(kind === "correct" ? "effect.correct" : "effect.errors")}</b>
        {classes != null && classes > rows.length && (
          <span className={note}>{t("effect.top", { n: rows.length, all: classes })}</span>
        )}
        {count_score != null && (
          <span className={note}>{t("effect.threshold", { n: count_score })}</span>
        )}
        <span className="ml-auto text-muted-foreground">
          {t("trial.number", { number: base })} → {t("trial.number", { number: trial })}
        </span>
      </div>
      <div className="overflow-x-auto">
        <table
          className="mt-1 w-full table-fixed border-collapse text-center"
          style={{ minWidth: 5.5 + seeds.length * 6.4 + "rem" }}
        >
          <thead>
            <tr>
              <th className="w-[5.5rem]" />
              {seeds.map((seed, i) => (
                <th key={seed} className="font-normal">
                  {rows[0].cells[i] ? (
                    <Button
                      size="small"
                      variant="link"
                      className="text-xs"
                      title={t("change.open")}
                      onClick={() =>
                        go(selectionRoute(experimentId, { trial, against: base, seed }, "all"))
                      }
                    >
                      {t("learn.seed", { seed })}
                    </Button>
                  ) : (
                    <span className={note}>{t("learn.seed", { seed })}</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {effects.predictions && (
              <tr className="border-b border-line">
                <th className="text-left font-medium" scope="row">
                  {t("effect.predictions")}
                </th>
                {effects.predictions.map((pair, i) => (
                  <td key={seeds[i]} className="px-1 py-1 [overflow-wrap:anywhere]">
                    {pair ? (
                      <>
                        <span className="text-muted-foreground">{pair[0].classes} → </span>
                        <b>{pair[1].classes}</b>
                        {pair[1].only != null && classes != null && classes > 1 && (
                          <strong className="block text-failed">
                            {t("effect.only", { name: pair[1].only, n: pair[1].total })}
                          </strong>
                        )}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                ))}
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.class_id ?? row.measure}>
                <th className="truncate pr-1 text-left font-medium" title={row.name} scope="row">
                  {row.name ?? t(`condition.${row.measure}`)}
                </th>
                {row.cells.map((c, i) => (
                  <td key={seeds[i]} className="px-1.5 py-1">
                    {!c ? (
                      "—"
                    ) : (
                      <>
                        <span className="whitespace-nowrap">
                          <span className="text-muted-foreground">{c.before} → </span>
                          <b>{c.after}</b>
                          {c.diff !== 0 && (
                            <b className={c.gain > 0 ? "text-annotated-ink" : "text-failed"}>
                              {" ("}
                              {c.diff > 0 ? "+" : "−"}
                              {Math.abs(c.diff)})
                            </b>
                          )}
                        </span>
                        <span
                          className="relative mt-0.5 block h-1.5 rounded-sm bg-track"
                          aria-hidden
                        >
                          <span className="absolute inset-y-0 left-1/2 border-l border-muted-foreground" />
                          <span
                            className={
                              "absolute inset-y-0 rounded-sm " +
                              (c.gain > 0 ? "bg-annotated" : "bg-failed")
                            }
                            style={{
                              left: (c.diff < 0 ? 50 - c.width : 50) + "%",
                              width: c.width + "%",
                            }}
                          />
                        </span>
                      </>
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TrialPathView({
  experimentId,
  path,
  inNote = false,
  preview,
  compareTo,
}: {
  compareTo?: number;
  preview?: Preview;
  experimentId: string;
  path: TrialPath;
  inNote?: boolean;
}) {
  const { version } = usePlanHistory();
  const { card, trial, proposal, decision, latest, measured } = path;
  const [open, setOpen] = useState(false);
  const hasLearning = !inNote && !!measured?.steps && !measured.untrained;
  const effects = path.paired_effects;
  const against = effects?.with_curve ? effects.base : compareTo;
  const hasDecisions = !!(
    effects?.rows.length ||
    latest?.result ||
    path.checks?.length ||
    path.options?.proposals.length ||
    path.options?.ideas.length
  );
  return (
    <article
      data-path={trial}
      aria-label={t("path.heading", { number: trial })}
      className="@container flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-sheet p-3 text-small [overflow-wrap:anywhere]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Links path={path} experimentId={experimentId} />
        <Delta path={path} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="m-0 min-w-0 text-heading">{proposal?.title || card.aim}</h3>
        <div className="flex flex-wrap items-center gap-3">
          {proposal?.tool === "trial_run" && (
            <Button
              variant="link"
              className="text-xs"
              onClick={() => openProposal(experimentId, proposal.id)}
            >
              {t("review.thisProposal")}
            </Button>
          )}
          {measured && (path.task === "detection" || path.task === "segmentation") && (
            <Button
              variant="link"
              className="text-xs"
              onClick={() => go(thresholdsRoute(experimentId, trial))}
            >
              {t("figure.trial_thresholds")}
            </Button>
          )}
          <Button
            className="text-xs"
            variant="link"
            onClick={() =>
              go({
                screen: "objects",
                experimentId,
                type: "figure",
                id: null,
                where: { name: "trial_program", trial },
                title: "",
              })
            }
          >
            {t("figure.trial_program")}
          </Button>
        </div>
      </div>
      {measured?.untrained && <span className={note}>{t("learn.noTrain", { trial })}</span>}
      {measured && <NetworkSummary trial={trial} experimentId={experimentId} />}
      {outsideText(card) && <b className="text-failed">{outsideText(card)}</b>}
      <div
        className={`grid min-w-0 items-start gap-3 ${hasLearning && hasDecisions ? "@min-[42rem]:grid-cols-[1.38fr_1fr]" : ""}`}
      >
        {hasLearning ? (
          <LearningPreview
            experimentId={experimentId}
            trial={trial}
            against={against}
            seed={against ? effects?.seed : undefined}
          />
        ) : null}
        {hasDecisions && (
          <div className="flex min-w-0 flex-col gap-2">
            <Conditions
              experimentId={inNote ? undefined : experimentId}
              checks={path.checks}
              metric={path.metric}
              base={card.base}
              trial={trial}
            />
            <EffectCounts path={path} experimentId={experimentId} />
            {latest?.result && (
              <div
                className="flex flex-wrap items-center gap-1.5 text-xs"
                data-verdict={latest.state}
              >
                <span className="text-muted-foreground">{t("path.conclusion")}</span>
                <b>
                  <Assessment thought={latest} compact />
                </b>
                {path.next_check != null && (
                  <Button
                    type="button"
                    size="small"
                    variant="link"
                    onClick={() => showPath(experimentId, path.next_check!)}
                  >
                    {t("path.nextCheck", { number: path.next_check })} →
                  </Button>
                )}
              </div>
            )}
            <NextIdeas key={`ideas-${trial}`} path={path} experimentId={experimentId} />
          </div>
        )}
      </div>
      <ChangePreview key={trial} path={path} preview={preview} experimentId={experimentId} />
      <details data-proof="" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className={summary}>{t("summary.why")}</summary>
        {open && (
          <div className="mt-2 flex min-w-0 flex-col gap-2">
            <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <h3 className="m-0 text-heading">{t("path.heading", { number: trial })}</h3>
              {proposal?.kind && (
                <span className="text-xs text-action">{t(`proposal.kind.${proposal.kind}`)}</span>
              )}
              {decision && (
                <span className={note}>
                  {t("path.by", {
                    who: actorName(decision.decided_by),
                    when: when(decision.decided_at),
                  })}
                </span>
              )}
              <Button
                data-plan-link={path.plan_id}
                variant="link"
                className="text-xs"
                onClick={() =>
                  go({
                    screen: "objects",
                    experimentId,
                    type: "plan",
                    where: {},
                    id: String(path.plan_id),
                    title: t("versions.history"),
                  })
                }
              >
                {t("versions.plan", { id: version(path.plan_id) })}
              </Button>
              {!inNote && (
                <Button
                  variant="link"
                  className={`ml-auto ${link}`}
                  onClick={() => go({ screen: "trial", experimentId, trial, from: "results" })}
                >
                  {t("card.open", { trial })}
                </Button>
              )}
            </header>
            <div className="grid grid-cols-1 gap-2 @min-[39rem]:grid-cols-3" data-steps="">
              <Evidence experimentId={experimentId} path={path} />
              <Change experimentId={experimentId} path={path} />
              <Outcome experimentId={experimentId} path={path} />
            </div>
            <div
              data-assessment=""
              className="flex flex-wrap items-baseline gap-x-2 rounded-md bg-answer px-3 py-2"
            >
              <b>{t("path.conclusion")}</b>
              {latest && (
                <span className={note}>
                  {t("thought.number", { number: latest.number })} · <Assessment thought={latest} />{" "}
                  · {when(latest.written_at)}
                </span>
              )}
              {latest && (
                <RecordedCheck thought={latest} trial={path.trial} experimentId={experimentId} />
              )}
              <AnswerText text={latest?.result || t("path.noResult")} />
            </div>
            <Uses experimentId={experimentId} path={path} />
            <details>
              <summary className={summary}>{t("path.details")}</summary>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {measured && (
                  <span>{t("path.measured", { run: measured.run, seed: measured.seed })}</span>
                )}
                <span>{linesText(card)}</span>
                <span>{modelText(card)}</span>
                {usageBadges(card).map((b) => (
                  <span key={b.key} className={b.over ? "text-failed" : ""}>
                    {b.text}
                    {b.over && t("card.usage.over")}
                  </span>
                ))}
              </div>
            </details>
          </div>
        )}
      </details>
    </article>
  );
}
