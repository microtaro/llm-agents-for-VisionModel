// Each trial as one card (definition 10; annotation's RunCardView): the trial it changes and that
// trial's mean, then what it changed (its aim, the proposal's kind, the program's lines, the
// model's items, the thought it checks), then what came of it (its mean, the difference and how it
// came out, its run's time, latency and memory), left to right with arrows; narrow, the boxes
// wrap. The facts are the server's (type card); the words lib/cards'.
import type { ReactNode } from "react";
import type { TrialCard } from "@/api/types";
import { t } from "@/i18n";
import {
  diffText,
  linesText,
  modelText,
  outsideText,
  planChangedText,
  resultText,
  usageBadges,
} from "@/lib/cards";
import { OUTCOME_MARK } from "@/lib/map";

const VERDICT_COLOR: Record<NonNullable<TrialCard["verdict"]>, string> = {
  hit: "text-annotated-ink",
  miss: "text-failed",
  unchanged: "text-muted-foreground",
  pending: "text-processing-ink",
  unjudged: "text-muted-foreground",
};

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 basis-48 flex-col gap-1 rounded-md border border-line bg-surface px-3 py-2">
      <span className="text-xs text-muted-foreground">{title}</span>
      {children}
    </div>
  );
}

function Arrow() {
  return (
    <span aria-hidden className="self-center text-muted-foreground">
      →
    </span>
  );
}

function Card({ card, onOpen }: { card: TrialCard; onOpen?: (trial: number) => void }) {
  const mark = OUTCOME_MARK[card.outcome];
  const diff = diffText(card);
  const model = modelText(card);
  const outside = outsideText(card);
  const planChanged = planChangedText(card);
  return (
    <article
      className={`flex flex-col gap-1.5 rounded-lg border bg-sheet p-2.5 ${card.best ? "border-action" : "border-line"}`}
      aria-label={t("trial.number", { number: card.trial })}
    >
      <div className="flex flex-wrap items-baseline gap-x-2">
        <b>{t("trial.number", { number: card.trial })}</b>
        {card.best && <span className="text-xs text-action">{t("map.best")}</span>}
        {onOpen && (
          <button
            type="button"
            className="ml-auto cursor-pointer bg-transparent p-0 text-xs text-action underline underline-offset-2"
            onClick={() => onOpen(card.trial)}
          >
            {t("card.open", { trial: card.trial })}
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-stretch gap-2">
        <Box title={t("card.base")}>
          {card.base === null ? (
            <span>{t("card.base.none")}</span>
          ) : (
            <>
              <span>{t("trial.number", { number: card.base })}</span>
              <span className="tabular-nums">
                {card.base_mean === null
                  ? t(
                      card.outcome === "base_other_scoring"
                        ? "map.outcome.base_other_scoring"
                        : "map.outcome.base_unscored",
                    )
                  : t("card.mean", { mean: card.base_mean.toFixed(3) })}
              </span>
            </>
          )}
        </Box>
        <Arrow />
        <Box title={t("card.changed", { trial: card.trial })}>
          <span className="line-clamp-3" title={card.aim}>
            {card.aim}
          </span>
          <span className="text-xs text-muted-foreground">
            {[
              card.kind ? t(`proposal.kind.${card.kind}`) : t("card.kind.person"),
              linesText(card),
            ].join(" · ")}
          </span>
          {model && <span className="text-xs">{model}</span>}
          {outside && <span className="text-xs text-failed">{outside}</span>}
          {card.thought !== null && (
            <span className="text-xs">{t("card.thought", { thought: card.thought })}</span>
          )}
          {planChanged && <span className="text-xs text-muted-foreground">{planChanged}</span>}
        </Box>
        <Arrow />
        <Box title={t("card.result")}>
          <span className="tabular-nums">
            <span style={{ color: mark.color }}>{mark.sign}</span> {resultText(card)}
          </span>
          {diff && (
            <span className="text-xs tabular-nums">
              {diff}
              {" · "}
              {t(`map.outcome.${card.outcome}`)}
            </span>
          )}
          {card.expected && (
            <span className="text-xs">
              {t("card.expected", { way: t(`map.expected.${card.expected}`) })}
              {card.verdict && (
                <b className={VERDICT_COLOR[card.verdict]}>
                  {" → "}
                  {t(`card.verdict.${card.verdict}`)}
                </b>
              )}
            </span>
          )}
          <span className="flex flex-wrap gap-1">
            {usageBadges(card).map((badge) => (
              <span
                key={badge.key}
                className={`rounded border px-1.5 text-xs tabular-nums ${badge.over ? "border-failed text-failed" : "border-line text-muted-foreground"}`}
              >
                {badge.text}
                {badge.over && ` ${t("card.usage.over")}`}
              </span>
            ))}
          </span>
        </Box>
      </div>
    </article>
  );
}

/** The cards given, the newest first (a set a worker showed, or the results tab's). */
export function CardList({
  cards,
  onOpen,
  titled = true,
}: {
  cards: TrialCard[];
  onOpen?: (trial: number) => void;
  /** Under the list's title; false: one trial's card in its note. */
  titled?: boolean;
}) {
  if (!cards.length) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={t("card.title")}>
      {titled && <h3 className="m-0 text-heading">{t("card.title")}</h3>}
      <ol className="m-0 flex list-none flex-col gap-2 p-0">
        {[...cards].reverse().map((card) => (
          <li key={card.trial}>
            <Card card={card} onOpen={onOpen} />
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What the trials are compared under (definition 7): the images they learn from and are scored
 * on, and the time one run may take now. */
export function Conditions({
  conditions,
}: {
  conditions: { train_images: number; val_images: number; limit_seconds: number } | undefined;
}) {
  if (!conditions) return null;
  const items = [
    t("conditions.train", { count: conditions.train_images.toLocaleString() }),
    t("conditions.val", { count: conditions.val_images.toLocaleString() }),
    t("conditions.limit", { time: Math.round(conditions.limit_seconds / 60) }),
  ];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs" aria-label={t("conditions.title")}>
      <span className="text-muted-foreground">{t("conditions.title")}</span>
      {items.map((text) => (
        <span key={text} className="rounded border border-line bg-surface px-1.5 py-0.5">
          {text}
        </span>
      ))}
    </div>
  );
}
