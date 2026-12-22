// The words of an experiment now (definition 3, 10), apart from the screen so they can be tested:
// whose turn it is and how far a run going is. The facts are the server's one place
// (progress.now); this only says them, and never decides itself whether the experiment goes.
import { changeText } from "@/lib/changes";
import type { BudgetUsed, ExperimentNow, RunNow, StopReason, TrialNow, Turn } from "@/api/types";
import { currentLang, t } from "@/i18n";

/** m:ss, or h:mm:ss from an hour on. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${rest}` : `${m}:${rest}`;
}

/** A stop reason's values as its words take them. */
export function reasonValues(reason: StopReason): Record<string, string | number> {
  return Object.fromEntries(
    Object.entries(reason).filter(
      (entry): entry is [string, string | number] =>
        typeof entry[1] === "string" || typeof entry[1] === "number",
    ),
  );
}


function overHours(reason: StopReason): boolean {
  const hours = reason.hours as number | null | undefined;
  const runs = reason.runs as number | null | undefined;
  const used = reason.used as number | undefined;
  return hours != null && (runs == null || (used ?? 0) < runs);
}

/** Why it stopped, in words (none: an empty string). A plateau short of the plan's target says
 * how far it is (definition 11: it is known not to reach it). */
export function reasonsText(reasons: StopReason[]): string {
  return reasons
    .map((r) =>
      t(
        r.code === "plateau" && "to_target" in r
          ? "going.reason.plateauShort"
          : r.code === "budget" && overHours(r)
            ? "going.reason.budgetHours"
            : `going.reason.${r.code}`,
        reasonValues(r),
      ),
    )
    .join(t("text.list"));
}

/** The decision is recorded before the running jobs finish stopping. */
export function experimentStopping(now: ExperimentNow) {
  return now.runs.length > 0 && now.status.reasons.some((reason) => reason.code === "stopped");
}

/** The first trial starts the experiment. Only a previously started one can resume. */
export function experimentControl(now: ExperimentNow) {
  if (now.turns.includes("ended") || experimentStopping(now)) return;
  // A budget already counts the current run. The limit can prevent the
  // next start while the current trial is still running or queued.
  if (now.runs.length || !now.status.reasons.length) return "experiment_stop" as const;
  if (now.status.started_at) return "experiment_start" as const;
}

/** Each turn of now in words, in the server's order. */
export function turnTexts(now: ExperimentNow): string[] {
  if (experimentStopping(now)) return [t("going.stopping")];
  const words: Record<Turn, () => string> = {
    ended: () => reasonsText(now.status.reasons.filter((r) => r.code === "adopted")),
    server: () => {
      const running = now.runs.filter((r) => r.state === "running").length;
      const queued = now.runs.length - running;
      return running ? t("now.server", { running, queued }) : t("now.server.queued", { queued });
    },
    answering: () =>
      [...new Set(now.answers.map((a) => a.agent))]
        .map((agent) => t("now.answering", { agent: agent ? t(`agent.${agent}`) : "" }))
        .join(t("text.list")),
    person: () => {
      const stopped = now.status.reasons.filter((r) => r.code !== "adopted");
      return [
        now.person.boxes ? t("now.person.boxes", { count: now.person.boxes }) : "",
        now.person.questions ? t("now.person.questions", { count: now.person.questions }) : "",
        now.steward_failures?.gave_up
          ? t("now.person.stewardFailed", { count: now.steward_failures.count })
          : "",
        // Never started is the plan stage, not a stop: its first trial starts it.
        stopped.length === 1 && stopped[0].code === "not_started"
          ? t("now.person.notStarted")
          : stopped.length
            ? t("now.person.stopped", { reasons: reasonsText(stopped) })
            : "",
      ]
        .filter(Boolean)
        .join(t("text.list"));
    },
    steward: () => t(now.woken ? "now.steward.woken" : "now.steward"),
  };
  return now.turns.map((turn) => words[turn]());
}

/** An epoch in words: one decimal (2.3), a whole one as it is (12). */
export function epochText(epoch: number): string {
  return Number.isInteger(epoch) ? String(epoch) : epoch.toFixed(1);
}

/** How far a run is, 0 to 1: its epoch against the epochs it plans (its Trainer's max_epochs; by
 * "epochs"), else its time against the limit (by "time": the program set no max_epochs). A run waiting has not begun. */
export function runShare(run: RunNow, nowMs: number): { share: number; by: "epochs" | "time" } {
  if (run.state === "queued") return { share: 0, by: "epochs" };
  const clip = (n: number) => Math.min(1, Math.max(0, n));
  if (run.epochs) return { share: clip((run.last?.epoch ?? 0) / run.epochs), by: "epochs" };
  const elapsed = run.since ? (nowMs - Date.parse(run.since)) / 1000 : 0;
  return { share: clip(elapsed / run.limit_seconds), by: "time" };
}

/** How far a trial is: which of its runs goes now (null: none goes yet), the share of the whole
 * (its runs ended, and how far each going one is), and whether a going one's share is by time. */
export function trialShare(
  trial: TrialNow,
  runs: RunNow[],
  nowMs: number,
): { current: number | null; share: number; byTime: boolean } {
  const going = runs.filter((r) => r.state === "running");
  const shares = going.map((r) => runShare(r, nowMs));
  const done = trial.ended + shares.reduce((sum, s) => sum + s.share, 0);
  return {
    current: going.length ? Math.min(...going.map((r) => r.run)) : null,
    share: trial.runs ? done / trial.runs : 0,
    byTime: shares.some((s) => s.by === "time"),
  };
}

/** A run in words: which it is, and for one going, its epoch against the epochs it plans, its
 * time against the limit, the images it has seen and its latest loss, from its records so far. */
export function runText(run: RunNow, nowMs: number): string {
  const which = t("now.run", { trial: run.trial, run: run.run, seed: run.seed });
  if (run.state === "queued") return t("now.run.queued", { which });
  const parts = [which];
  if (run.preparing)
    parts.push(
      t("now.run.weights", {
        model: run.preparing.model,
        index: run.preparing.index + 1,
        count: run.preparing.count,
        elapsed: clock((nowMs - Date.parse(run.preparing.since)) / 1000),
      }),
    );
  const epoch = run.last?.epoch;
  if (epoch != null)
    parts.push(
      run.epochs
        ? t("now.run.epochs", {
            epoch: epochText(epoch),
            planned: epochText(run.epochs),
            share: Math.floor(runShare(run, nowMs).share * 100),
          })
        : t("now.run.epochs.unplanned", { epoch: epochText(epoch) }),
    );
  if (run.since)
    parts.push(
      t("now.run.time", {
        elapsed: clock((nowMs - Date.parse(run.since)) / 1000),
        limit: clock(run.limit_seconds),
      }),
    );
  if (run.last)
    parts.push(
      t("now.run.seen", {
        seen: run.last.seen.toLocaleString(currentLang()),
        count: run.last.seen,
      }),
      t("now.run.loss", { loss: run.last.loss.toFixed(3) }),
    );
  return parts.join(t("text.list"));
}

/** A trial going in words (annotation's RunBar: which, how far, by what): which of its runs goes
 * and how far the whole is (or that it waits), then what it aims at and what it is compared
 * with. */
export function trialTexts(
  trial: TrialNow,
  runs: RunNow[],
  nowMs: number,
): [string, string, string] {
  const { current, share } = trialShare(trial, runs, nowMs);
  return [
    current === null
      ? t("now.trial.waiting", { trial: trial.number, runs: trial.runs, ended: trial.ended })
      : t("now.trial", {
          trial: trial.number,
          runs: trial.runs,
          current,
          share: Math.floor(share * 100),
        }),
    t("now.trial.aim", { aim: trial.aim }),
    trial.base === null ? t("now.trial.first") : t("now.trial.base", { base: trial.base }),
  ];
}

/** The runs going or waiting of a trial, in the server's order. */
export function runsOf(now: ExperimentNow, trial: number): RunNow[] {
  return now.runs.filter((r) => r.trial === trial);
}

/** A run's watch points as a chart draws them: the main metric at each epoch's end the server
 * measured, the plan's target as a level line across the planned epochs, and the epochs it could
 * not measure (said, never drawn as a value). */
export function watchSeries(
  run: RunNow,
  watching: ExperimentNow["watching"],
): {
  points: { x: number; y: number }[];
  target: { x: number; y: number }[];
  failed: number[];
} {
  const watch = run.watch ?? [];
  const points = watch
    .filter((p) => p.val_watch && Number.isFinite(p.val_watch[watching.metric]))
    .map((p) => ({ x: p.epoch, y: p.val_watch![watching.metric] }));
  const end = run.epochs ?? Math.max(1, ...points.map((p) => p.x));
  const target =
    watching.target === null
      ? []
      : [
          { x: 0, y: watching.target },
          { x: end, y: watching.target },
        ];
  return { points, target, failed: watch.filter((p) => p.error).map((p) => p.epoch) };
}

/** Where a run going changed how it trains, as marks on its epoch charts (B7): those with no
 * epoch (the program did not say what it learns from) cannot be placed, and are left out. */
export function changeMarks(run: RunNow): { x: number; label: string }[] {
  return (run.changes ?? [])
    .filter((c) => c.epoch !== null)
    .map((c) => ({ x: c.epoch as number, label: changeText(c) }));
}

const hoursText = (hours: number) => String(Number(hours.toFixed(2)));

/** The budget and what is used of it, in words: the runs counted, the hours (with how long a run
 * takes here once one ended). The one place both the now and the status say it. */
export function budgetText(budget: BudgetUsed): string {
  const parts = [
    budget.runs === null
      ? t("going.budget.none", { used: budget.used })
      : t("going.budget", { used: budget.used, runs: budget.runs }),
  ];
  if (budget.hours !== null)
    parts.push(
      t("going.budget.hours", {
        used: hoursText(budget.used_hours),
        hours: hoursText(budget.hours),
      }),
    );
  if (budget.hours_per_run !== null)
    parts.push(t("going.budget.perRun", { hours: hoursText(budget.hours_per_run) }));
  return parts.join(t("text.list"));
}
