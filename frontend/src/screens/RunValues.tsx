// Both a recent run and a saved call carry the actual task's scores. The
// selected evaluation of a run never borrows a metric from another split.
import type { Run, Scores } from "@/api/types";
import { has, t, when } from "@/i18n";
import { runStateText } from "@/lib/work";

type ScoredRun = Run & { trial: number };
type Evaluation = { trial: number; run: number; seed: number; split: string; scores: Scores };
export type RunValue = ScoredRun | Evaluation;

export function RunValues({ items }: { items: RunValue[] }) {
  return (
    <ul className="m-0 flex min-w-0 list-none flex-col gap-2 p-0" data-run-values="">
      {items.map((item) => {
        const run = "scores" in item ? null : item;
        const split = "scores" in item ? item.split : "val_select";
        const number = "scores" in item ? item.run : item.number;
        const metrics = Object.entries(
          ("scores" in item ? item.scores : item.evaluations?.val_select)?.task ?? {},
        );
        return (
          <li
            key={`${item.trial}-${number}-${split}`}
            className="flex min-w-0 flex-col gap-1.5 rounded border border-line bg-surface px-3 py-2"
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-small">
              <b>{t("trial.run", { trial: item.trial, run: number })}</b>
              <span>
                {t("objects.col.seed")} {item.seed ?? "—"}
              </span>
              {run && (
                <span className={run.error ? "text-failed" : ""}>
                  {runStateText(run.status, run.usage?.from_checkpoint)}
                </span>
              )}
              <span className="rounded bg-sheet px-2 text-xs">{t(`snapshot.split.${split}`)}</span>
              {run?.ended_at && (
                <time className="ml-auto text-xs text-muted-foreground">{when(run.ended_at)}</time>
              )}
            </div>
            {run?.error && (
              <p className="m-0 text-small text-failed [overflow-wrap:anywhere]">
                {run.error.split("\n").at(-1)}
              </p>
            )}
            {metrics.length ? (
              <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(9.5rem,100%),1fr))] gap-1.5">
                {metrics.map(([key, n]) => (
                  <div key={key} className="min-w-0 rounded bg-sheet px-2 py-1">
                    <dt
                      title={key}
                      className="text-xs text-muted-foreground [overflow-wrap:anywhere]"
                    >
                      {has(`figure.axis.${key}`) ? t(`figure.axis.${key}`) : key}
                    </dt>
                    <dd className="m-0 font-semibold tabular-nums">
                      {Number.isFinite(n) ? n.toFixed(4) : "—"}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <span className="text-small text-muted-foreground">
                {t(run && run.status !== "scored" ? "path.noScore" : "path.unknown")}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
