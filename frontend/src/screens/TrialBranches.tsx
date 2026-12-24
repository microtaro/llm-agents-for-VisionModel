// A line always comes from the recorded base. Eye marks belong to the
// selected trial's earlier evidence, regardless of later thought revisions.
import { type ReactNode, useEffect, useRef } from "react";
import { ArrowRight, Eye, MessageSquareText } from "lucide-react";
import type { TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { branches } from "@/lib/branches";
import { go, showPath } from "@/lib/route";
import { toLineOfBox } from "@/lib/viewState";
import { metricName } from "./TrialComparison";

function score({ card }: TrialPath) {
  if (card.outcome === "going") return t("branches.going");
  if (card.outcome === "other_scoring") return t("branches.other");
  return card.mean?.toFixed(4) ?? t("branches.fail");
}

export function TrialBranches({
  experimentId,
  paths,
  trial,
  select,
  children,
}: {
  experimentId: string;
  paths: TrialPath[];
  trial?: number;
  select?: (trial: number) => void;
  children?: ReactNode;
}) {
  const compact = !!select;
  const { nodes, columns, tracks, focus } = branches(paths, trial);
  const dense = compact && tracks > 2;
  const STEP = dense ? 210 : compact ? 187 : 238;
  const CARD = dense ? 178 : compact ? 158 : 186;
  const ROW = dense ? 33 : compact ? 57 : 84;
  const GAP = dense ? 5 : compact ? 7 : 12;
  const width = STEP * (columns - 1) + CARD;
  const height = tracks * ROW - GAP;
  const space = useRef<HTMLDivElement>(null);
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const board = space.current;
    const node = active.current;
    if (!board || !node) return;
    // Keep this scroll local. Switching trials must not move the conversation.
    if (
      node.offsetLeft < board.scrollLeft ||
      node.offsetLeft + node.offsetWidth > board.scrollLeft + board.clientWidth
    )
      board.scrollLeft = node.offsetLeft + (node.offsetWidth - board.clientWidth) / 2;
    if (
      node.offsetTop < board.scrollTop ||
      node.offsetTop + node.offsetHeight > board.scrollTop + board.clientHeight
    )
      board.scrollTop = node.offsetTop + (node.offsetHeight - board.clientHeight) / 2;
  }, [trial, columns, tracks]);
  if (!paths.length) return null;
  const x = (d: number) => d * STEP;
  const y = (r: number) => r * ROW + (ROW - GAP) / 2;
  const proposal = focus?.proposal;
  const single = paths.every(({ card }) => card.scored === 1 && card.runs === 1);
  return (
    <section className="@container min-w-0" data-branches="">
      {compact ? (
        <header className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="m-0 text-body">{t("branches.title")}</h2>
          <span className="text-small text-muted-foreground">
            {single
              ? metricName(paths[0].metric)
              : t("path.avg", { metric: metricName(paths[0].metric) })}
          </span>
          <span className="ml-auto">{children}</span>
        </header>
      ) : (
        <header className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          <h2 className="m-0 text-heading">{t("branches.title")}</h2>
          <span className="text-xs text-muted-foreground">
            {t("path.avg", { metric: metricName(paths[0].metric) })} {single && t("path.single")}
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-1.5 text-xs">
            <ArrowRight aria-hidden className="size-4" />
            {t("branches.base")}
            <Eye aria-hidden className="ml-2 size-4 text-action" />
            {t("branches.ref")}
          </span>
        </header>
      )}
      <div className={compact ? "" : "overflow-hidden rounded-md border border-line bg-surface"}>
        <div
          ref={space}
          data-restore="branches"
          className={
            compact
              ? "relative max-h-[12.5rem] overflow-auto p-1 [scrollbar-width:thin]"
              : "relative max-h-[36vh] overflow-auto p-2"
          }
        >
          <div
            className="relative mx-auto flex flex-col gap-1 @min-[29rem]:block @min-[29rem]:h-(--diagram-height) @min-[29rem]:w-(--diagram-width)"
            style={
              {
                "--diagram-height": `${height}px`,
                "--diagram-width": `${width}px`,
              } as React.CSSProperties
            }
          >
            <svg
              aria-hidden
              className="absolute inset-0 hidden text-muted-foreground @min-[29rem]:block"
              width={width}
              height={height}
            >
              {nodes.map(({ path, parent, depth, centre }) => {
                if (!parent) return null;
                const start = x(parent.depth) + CARD,
                  end = x(depth),
                  top = y(parent.centre),
                  bottom = y(centre);
                const mid = (start + end) / 2;
                return (
                  <g key={path.trial} className={path === focus ? "text-action" : ""}>
                    <path
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={path === focus ? 2 : 1.5}
                      d={`M${start} ${top} C${mid + 8} ${top} ${mid - 8} ${bottom} ${end - 6} ${bottom}`}
                    />
                    <path fill="currentColor" d={`M${end - 8} ${bottom - 4}l8 4-8 4z`} />
                  </g>
                );
              })}
            </svg>
            {nodes.map(({ path, parent, depth, centre, reference }) => {
              const n = path.trial;
              const number =
                t("trial.number", { number: n }) + (path.card.best ? " · " + t("path.top") : "");
              const base =
                path.card.base == null
                  ? ""
                  : parent
                    ? t("branches.previous", { number: parent.path.trial })
                    : t("branches.noBase");
              const cited =
                !compact && reference && focus ? t("branches.chosen", { number: focus.trial }) : "";
              const title = [
                number,
                path.model,
                compact ? path.proposal?.title : undefined,
                score(path),
                base,
                cited,
                t(`map.outcome.${path.card.outcome}`),
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={path === focus}
                  aria-label={title}
                  title={title}
                  data-branch={n}
                  ref={path === focus ? active : null}
                  onClick={() =>
                    select
                      ? select(n)
                      : go({ screen: "experiment", experimentId, tab: "history", trial: n })
                  }
                  className="flex min-w-0 cursor-pointer flex-col items-stretch justify-center gap-0.5 rounded-md border border-line bg-sheet px-2 py-1 text-left hover:border-action focus-visible:outline-2 focus-visible:outline-action aria-pressed:border-action aria-pressed:bg-selected aria-pressed:inset-ring-1 aria-pressed:inset-ring-action @min-[29rem]:absolute @min-[29rem]:w-(--node-width) @min-[29rem]:h-(--node-height)"
                  style={
                    {
                      left: x(depth),
                      top: centre * ROW,
                      "--node-width": `${CARD}px`,
                      "--node-height": `${ROW - GAP}px`,
                    } as React.CSSProperties
                  }
                >
                  <span className="flex flex-wrap items-center gap-1.5 text-small">
                    <b>{number}</b>
                    {dense && path.model && (
                      <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                        {path.model}
                      </span>
                    )}
                    {cited && <Eye aria-hidden data-cited={n} className="size-4 text-action" />}
                    {base && (
                      <span
                        className={`text-xs text-muted-foreground ${parent ? "@min-[29rem]:hidden" : ""}`}
                      >
                        {base}
                      </span>
                    )}
                    <b
                      className={`ml-auto tabular-nums ${path.card.outcome === "failed" ? "text-failed" : ""}`}
                    >
                      {score(path)}
                      {!compact && !single && path.card.scored > 0 && (
                        <span className="ml-1 text-xs font-normal">
                          {t("path.scored", { count: path.card.scored })}
                        </span>
                      )}
                    </b>
                  </span>
                  {!dense && (
                    <span
                      className={
                        compact
                          ? "truncate text-xs"
                          : "line-clamp-2 text-xs [overflow-wrap:anywhere]"
                      }
                    >
                      {path.model ?? path.card.aim}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        {compact ? null : focus ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-3 py-1.5 text-small">
            <strong
              title={focus.card.aim}
              className="line-clamp-2 min-w-0 flex-1 basis-48 [overflow-wrap:anywhere]"
            >
              {proposal?.title || focus.card.aim}
            </strong>
            {proposal && (
              <Button size="small" variant="link" onClick={() => toLineOfBox(proposal)}>
                <MessageSquareText aria-hidden className="size-4" />
                {t("branches.decision", { n: focus.trial })}
              </Button>
            )}
            <Button size="small" onClick={() => showPath(experimentId, focus.trial)}>
              {t("branches.result", { n: focus.trial })}
              <ArrowRight aria-hidden className="size-4" />
            </Button>
          </div>
        ) : trial ? (
          <p className="mx-3 text-muted-foreground">{t("note.noTrial", { trial })}</p>
        ) : null}
      </div>
    </section>
  );
}
