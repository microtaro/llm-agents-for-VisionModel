// The figures' words apart from the screen, so they can be tested: a figure's name with what it
// reads, and the figure a worker looked at in a line of its chat (look) as a set the right shows.
import type { AgentEvent, Shown, TaskAxes } from "@/api/types";
import { t } from "@/i18n";
import { useApi } from "@/lib/useApi";
import { textOf } from "@/lib/values";

/** The experiment's task's axes (its scoring's), null while it is read or with no experiment. */
export function useTaskAxes(experimentId: string | null): TaskAxes | null {
  const experiment = useApi<{ scoring: { axes: TaskAxes } }>(
    experimentId ? `/v1/experiments/${experimentId}` : null,
  );
  return experiment.data?.scoring.axes ?? null;
}


export function axisWords(axes: TaskAxes | null): { axis: string; metric: string } {
  return {
    axis: axes ? t(`figure.axis.${axes.class}`) : t("text.reading"),
    metric: axes ? t(`figure.axis.${axes.fit}`) : t("text.reading"),
  };
}

/** A figure's name in words, with the trial or class it reads ("Confusion matrix (Trial 2)"), in
 * the experiment's task's words (axes). */
export function figureTitle(where: Record<string, unknown>, axes: TaskAxes | null): string {
  const name =
    where.name === "trial_program" && where.proposal
      ? t("edit.proposal")
      : t(`figure.${textOf(where.name)}`, axisWords(axes));
  if (where.name === "trials_curve" && where.trial == null) return t("learn.lossOverview");
  const parts: string[] = [];
  if (where.trial !== undefined && where.trial !== null)
    parts.push(t("trial.number", { number: textOf(where.trial) }));
  if (where.name === "trials_curve" && where.seed != null)
    parts.push(t("learn.seed", { seed: textOf(where.seed) }));
  if (where.name === "trial_thresholds") {
    if (where.cutoff != null) parts.push(t("change.threshold", { score: textOf(where.cutoff) }));
    for (const key of ["missed", "extra"]) {
      const max = where["max_" + key];
      if (max != null) parts.push(t(`condition.${key}`) + " ≤ " + textOf(max));
    }
  }
  if (
    (where.name === "trials_curve" || (where.name === "trial_program" && where.proposal)) &&
    where.series
  ) {
    parts.push(t(`review.series.${textOf(where.series)}`));
    if (where.step != null)
      parts.push(
        where.from_step != null
          ? t("learn.range", { from: textOf(where.from_step), to: textOf(where.step) })
          : t("review.step", { n: textOf(where.step) }),
      );
  }
  if (where.label !== undefined && where.label !== null) parts.push(textOf(where.label));
  return parts.length ? t("figure.titleWith", { name, what: parts.join(t("text.list")) }) : name;
}

/** The figure a worker looked at in a line of its chat, as a set the right shows; null for any
 * other line. */
export function lookedOf(
  event: Pick<AgentEvent, "kind" | "data">,
  axes: TaskAxes | null,
): Shown | null {
  const data = event.data ?? {};
  if (event.kind !== "note" || data.note !== "looked") return null;
  if (!data.figure || typeof data.figure !== "object") return null;
  const where = data.figure as Shown["where"];
  return { type: "figure", id: null, where, count: 1, title: figureTitle(where, axes) };
}


export function fitImagesText(images: unknown): string | null {
  if (!images || typeof images !== "object") return null;
  const n = images as { used?: number; holdout?: number; val_select?: number };
  return t("fit.images", {
    used: textOf(n.used),
    holdout: textOf(n.holdout),
    val: textOf(n.val_select),
  });
}


export function untrainedText(untrained: unknown): string | null {
  if (!Array.isArray(untrained) || untrained.length === 0) return null;
  return t("figure.untrained", { trials: untrained.map(textOf).join(t("text.list")) });
}

/** What a trial's model is for, as the structure figure says it beside its layers. */
export interface ModelAbout {
  aim: string;
  base: number | null;
  backbone: string | null;
  shelf: boolean | null;
  changed: string[] | null;
  added: number;
  removed: number;
  thought: {
    number: number;
    hypothesis: string;
    check: string;
    state: string;
    result: string | null;
  } | null;
}


export function aboutTexts(about: ModelAbout): string[] {
  const lines = [t("figure.about.aim", { aim: about.aim })];
  lines.push(
    about.backbone === null
      ? t("figure.about.noModel")
      : t(about.shelf ? "figure.about.model" : "figure.about.modelOff", { model: about.backbone }),
  );
  if (about.base === null) lines.push(t("figure.about.first"));
  else {
    const items = about.changed?.length
      ? about.changed.map((item) => t(`plan.changeable.${item}`)).join(t("text.list"))
      : t(about.changed ? "figure.about.noItems" : "figure.about.itemsUnknown");
    lines.push(
      t("figure.about.changes", {
        base: about.base,
        items,
        added: about.added,
        removed: about.removed,
      }),
    );
  }
  if (about.thought)
    lines.push(
      t("figure.about.thought", {
        number: about.thought.number,
        hypothesis: about.thought.hypothesis,
        state: t(`thought.state.${about.thought.state}`),
      }),
    );
  return lines;
}
