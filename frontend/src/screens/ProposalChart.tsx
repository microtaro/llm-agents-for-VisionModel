// Measurements returned to the worker before it proposed a change. Selecting one
// names the archived read, split and step in the conversation, including step zero.
import { ChartLine } from "lucide-react";
import { t } from "@/i18n";
import { Button } from "@/components/ui/button";
import { go } from "@/lib/route";
import {
  proposalWhere,
  type Review,
  type ChartReview,
  ideaWhere,
  type Trace,
  type Cursor,
} from "@/lib/proposalReview";
import type { CurveSeries } from "@/api/types";
import { metricName } from "./TrialComparison";
import { LearningChart } from "./LearningChart";
const score = (n: number) => n.toFixed(4);
const trialName = (n: number) => t("trial.number", { number: n });
function RecordedFacts({ rows }: { rows: Trace[] }) {
  return (
    <div data-before="" className="flex flex-col gap-1.5">
      {rows.map((row) => (
        <div
          key={row.trial}
          className="flex flex-col gap-1.5 rounded-md border border-line bg-sheet p-2 text-small"
        >
          <div className="flex flex-wrap items-center gap-2">
            <b>{trialName(row.trial)}</b>
            <span className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {row.model}
            </span>
            {row.untrained && <span className="text-xs">{t("path.untrained")}</span>}
            <b className="ml-auto">
              {metricName(row.metric)} {row.mean == null ? "—" : score(row.mean)}
            </b>
          </div>
          {row.classes.slice(0, 3).map((c) => (
            <div key={c.class} className="flex flex-wrap items-center gap-x-4">
              <span>{c.class}</span>
              <span>
                {t("path.missed")} <b>{c.wrong}</b>
              </span>
              <span>
                {t("path.extra")} <b>{c.extra}</b>
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function MeasuredErrors({ later }: { later: NonNullable<Review["later"]> }) {
  const [before, after] = later.counts ?? [];
  if (!before || !after) return null;
  return (
    <div
      data-measured-errors=""
      className="flex min-w-0 flex-col gap-1.5 rounded-md border border-line bg-sheet p-2 tabular-nums"
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-1 text-xs">
        <b>{t("review.counts")}</b>
        <span className="text-muted-foreground">
          {t("trial.run", { trial: before.trial, run: before.run })} →{" "}
          {t("trial.run", { trial: after.trial, run: after.run })}
        </span>
      </div>
      {(["missed", "extra"] as const).map((k) => {
        const scale = Math.max(before[k], after[k], 1);
        return (
          <div
            key={k}
            className="grid grid-cols-[6rem_minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2"
          >
            <span className="text-xs">{t(`path.${k}`)}</span>
            {[before, after].flatMap((r, i) => [
              i > 0 && (
                <span key="direction" aria-hidden>
                  →
                </span>
              ),
              <span key={r.trial} className="flex min-w-0 items-center gap-1.5">
                <b>{r[k]}</b>
                <span className="h-1.5 flex-1 rounded bg-track">
                  <span
                    className={`block h-full rounded ${i ? "bg-action" : "bg-muted-foreground"}`}
                    style={{ width: (100 * r[k]) / scale + "%" }}
                  />
                </span>
              </span>,
            ])}
          </div>
        );
      })}
      {later.count_score != null && (
        <span className="text-xs text-muted-foreground">
          {t("review.threshold", { n: later.count_score })}
        </span>
      )}
    </div>
  );
}

export function ProposalChart({
  review,
  proposal,
  edit,
  experimentId,
  archived,
}: {
  review: ChartReview;
  proposal?: string;
  edit?: string;
  experimentId: string;
  archived: boolean;
}) {
  const { sources, series } = review;
  const choose = (which: CurveSeries, point?: Cursor) => {
    if (archived || (!proposal && !review.thought)) return;
    go(
      {
        screen: "objects",
        experimentId,
        type: proposal ? "figure" : "thought",
        id: null,
        where: proposal
          ? proposalWhere(proposal, which, point, edit)
          : ideaWhere(review.thought!, which, point),
        title: proposal ? "" : t("thought.number", { number: review.thought!.number }),
      },
      "select",
    );
  };

  return (
    <section className="flex min-w-0 flex-col gap-2 text-small" data-evidence="">
      {(sources.length > 0 || review.unavailable.length > 0 || !!review.comparisons?.length) &&
        !series && (
          <b className="flex items-center gap-1">
            <ChartLine aria-hidden className="size-4 text-action" />
            {t("review.observed")}
          </b>
        )}
      {series ? (
        <LearningChart
          review={review}
          heading={t("review.observed")}
          choose={archived ? undefined : choose}
        />
      ) : (
        <RecordedFacts rows={sources} />
      )}
      {review.comparisons?.map((pair) => (
        <div
          key={pair.call}
          data-read-pair=""
          className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded border border-line bg-sheet p-2 text-xs tabular-nums"
        >
          <b>{metricName(pair.metric)}</b>
          {pair.sides.map((side) => (
            <span key={side.trial} className="inline-flex items-baseline gap-1">
              {trialName(side.trial)} <b className="text-body">{score(side.mean)}</b>
            </span>
          ))}
          {!archived && (
            <Button
              variant="link"
              className="ml-auto text-xs"
              onClick={() =>
                go({
                  screen: "objects",
                  experimentId,
                  id: null,
                  type: "agent_call",
                  where: { call: pair.call },
                  title: t("archive.number", { id: pair.call }),
                })
              }
            >
              {t("review.pair", { call: pair.call })}
            </Button>
          )}
        </div>
      ))}
      {review.unavailable.length > 0 && (
        <span role="status" className="text-failed">
          {t("review.lost", { trials: review.unavailable.join(", ") })}
        </span>
      )}
      {review.reason && (
        <div className="min-w-0 [overflow-wrap:anywhere]" data-reason="">
          <b className="mr-2 text-xs text-muted-foreground">{t("review.why")}</b>
          {review.reason}
        </div>
      )}
      {review.later && <MeasuredErrors later={review.later} />}
      {!archived && sources.length > 0 && (
        <div className="flex flex-wrap gap-x-3">
          {sources.map((source) => (
            <Button
              key={source.trial}
              variant="link"
              className="text-xs"
              onClick={() =>
                go({
                  screen: "objects",
                  experimentId,
                  id: null,
                  type: "agent_call",
                  where: { call: source.call! },
                  title: t("archive.number", { id: source.call! }),
                })
              }
            >
              {t("review.source", { trial: source.trial, call: source.call! })}
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
