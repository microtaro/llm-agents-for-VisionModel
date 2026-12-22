// The words of the work's lines (annotation's lib/work.ts), apart from the screen so they can be
// tested: what a person changed when applying, the server's own lines in a worker's
// conversation, and the jobs of the line of work.
import type { AgentEvent, Job, TaskAxes } from "@/api/types";
import { has, t } from "@/i18n";
import { formatBytes } from "@/lib/bytes";
import { figureTitle } from "@/lib/figures";
import { epochText } from "@/lib/now";
import { textOf } from "@/lib/values";
import { planValueText, withdrawnWhy } from "./talk";

/** What a person changed when applying, in words ("measure accuracy→top5"). */
export function changedText(
  changed: Record<string, [unknown, unknown]> | null | undefined,
): string {
  if (!changed) return "";
  return Object.entries(changed)
    .map(
      ([key, [before, after]]) =>
        `${t(`plan.item.${key}`)} ${planValueText(key, before)}→${planValueText(key, after)}`,
    )
    .join(t("box.join"));
}

/** How a run ended, in words, else that it waits or goes: one a person stopped that was scored
 * by its last checkpoint says which epoch's (training._stopped). The one place it is said. */
export function runStateText(status: unknown, checkpoint?: unknown): string {
  if (!status) return t("run.status.unended");
  const kept = (checkpoint ?? null) as { epoch?: unknown } | null;
  if (status === "stopped" && kept)
    return typeof kept.epoch === "number"
      ? t("run.status.stoppedScored", { epoch: epochText(kept.epoch) })
      : t("run.status.stoppedScoredLast");
  return t(`run.status.${textOf(status)}`);
}

/** The words of the server's own line in a worker's conversation (a box decided, a request
 * handed over, parts of an answer it could not use); a figure looked at in the experiment's task's
 * words (axes). */
export function noteText(event: Pick<AgentEvent, "data" | "text">, axes: TaskAxes | null): string {
  const data = event.data ?? {};
  const note = textOf(data.note) || event.text;
  if (note === "run_ended")
    return t("work.note.run_ended", {
      trial: textOf(data.trial),
      run: textOf(data.run),
      status: runStateText(data.status, data.checkpoint),
    });
  if (note === "experiment_stopped")
    return t("work.note.experiment_stopped", {
      reasons: (Array.isArray(data.reasons) ? data.reasons : [])
        .map((r) => t(`going.code.${textOf(r)}`))
        .join(t("text.list")),
    });
  if (note === "looked")
    return t("work.note.looked", {
      figure: figureTitle((data.figure ?? {}) as Record<string, unknown>, axes),
      question: textOf(data.question),
    });
  if (note === "handed")
    return t("work.note.handed", { agent: t(`agent.${textOf(data.to_agent)}`) });
  // An experiment the worker's answer named with another's name, after it answered again: its
  // words are shown as they are, the right name said.
  if (note === "answer_names")
    return t("work.note.answer_names", {
      names: (Array.isArray(data.parts) ? (data.parts as Record<string, unknown>[]) : [])
        .map((p) => t("work.names.pair", { number: textOf(p.number), name: textOf(p.name) }))
        .join(t("box.join")),
    });
  // The parts of a worker's answer the server could not use, after it answered again.
  if (note === "answer_unused")
    return t("work.note.answer_unused", {
      parts: (Array.isArray(data.parts) ? (data.parts as Record<string, unknown>[]) : [])
        .map((p) => t(`work.unused.${textOf(p.part)}`, { label: textOf(p.label) }))
        .join(t("box.join")),
    });
  if (note === "box_withdrawn")
    return t("work.note.box_withdrawn", {
      title: textOf(data.title),
      why: t(...withdrawnWhy(data.outcome as Record<string, unknown> | null)),
    });
  if (note === "box_made")
    return t("work.note.boxMade", {
      agent: t(`agent.${textOf(data.by_agent)}`),
      title: textOf(data.title),
    });
  if (note === "box_declined") {
    const reason = (data.outcome as { text?: string } | null)?.text;
    if (reason) return t("work.note.declinedWithText", { title: textOf(data.title), text: reason });
  }
  if (note === "box_applied" && data.changed)
    return t("work.note.box.changed", {
      title: textOf(data.title),
      changes: changedText(data.changed as Record<string, [unknown, unknown]>),
    });
  return t(`work.note.${note}`, { title: textOf(data.title) });
}

/** Why a job waits, in words; held for memory, how much is free and how much it waits for. */
export function waitText(job: Job): string {
  if (job.wait_reason === "memory" && job.memory?.free_mb != null)
    return t("work.wait.memoryAmount", {
      free: formatBytes(job.memory.free_mb * 1024 * 1024),
      need: formatBytes(job.memory.need_mb * 1024 * 1024),
    });
  return job.wait_reason ? t(`work.wait.${job.wait_reason}`) : "";
}

/** A job's title in words: a run's "3-1" is its trial and run; an answer's is the person's
 * words, or the server's request in words (the steward woken: steward_turn), with its kind. */
/** A run's job names its trial and run ("2-1": the server's title, routes.py); null for
 * another job. */
export function runOfJob(job: Job): { trial: number; run: number } | null {
  if (job.kind !== "run") return null;
  const [trial, run] = job.title.split("-").map(Number);
  return { trial, run };
}

export function jobTitle(job: Job): string {
  const of = runOfJob(job);
  if (of) return t("work.job.trialRun", of);
  const server = `work.job.title.${job.title}`;
  return `${t(`work.job.kind.${job.kind}`)}: ${has(server) ? t(server) : job.title}`;
}
