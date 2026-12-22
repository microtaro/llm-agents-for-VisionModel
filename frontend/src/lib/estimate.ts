import type { Estimate, EstimateModel } from "@/api/types";
import { t, when } from "@/i18n";

/** A span of seconds as the estimate says it: seconds, minutes or hours, rounded. */
export function spanText(seconds: number): string {
  if (seconds < 60) return t("estimate.seconds", { n: Math.max(1, Math.round(seconds)) });
  if (seconds < 3600) return t("estimate.minutes", { n: Math.round(seconds / 60) });
  return t("estimate.hours", { n: Number((seconds / 3600).toFixed(1)) });
}

/** Where it is measured: the app's own machine, or another by its name. */
function machineText(machine: string): string {
  return machine === "local"
    ? t("estimate.machine.local")
    : t("estimate.machine.named", { name: machine });
}

/** The snapshot's counts and how the estimate reckons, the first line. */
export function countsText(estimate: Estimate): string {
  return t("estimate.counts", {
    ...estimate.counts,
    machine: machineText(estimate.machine),
    epochs: estimate.epochs,
  });
}

/** One model's line: what a run takes, by part, and the budget's runs at that; or why there is
 * no measure yet. */
export function modelText(estimate: Estimate, m: EstimateModel): string {
  const machine = machineText(estimate.machine);
  if (m.state === "measured" && m.parts && m.run_seconds !== undefined) {
    const parts = (["training", "watch", "evaluation", "checkpoints", "loading"] as const)
      .map((k) => t(`estimate.part.${k}`, { span: spanText(m.parts![k]) }))
      .join(t("text.list"));
    const runs = estimate.budget?.runs;
    return [
      t("estimate.measured", {
        model: m.model,
        image: Number(m.image_seconds!.toPrecision(2)),
        device: m.device ?? "",
        px: m.px ?? 0,
        batch: m.batch ?? 0,
        repeats: m.repeats ?? 0,
        at: when(m.at ?? ""),
        run: spanText(m.run_seconds),
        parts,
      }),
      ...(runs ? [t("estimate.budget", { runs, span: spanText(m.run_seconds * runs) })] : []),
    ].join(t("text.sentence"));
  }
  if (m.state === "queued")
    return t(m.wait_reason === "machine" ? "estimate.unreached" : "estimate.queued", {
      model: m.model,
      machine,
    });
  if (m.state === "running") return t("estimate.running", { model: m.model, machine });
  if (m.state === "failed") return t("estimate.failed", { model: m.model, error: m.error ?? "" });
  return t(`estimate.${m.state}`, { model: m.model });
}

/** Said in place of the models' lines while the plan names none. */
export function noModelsText(estimate: Estimate): string {
  return t("estimate.noModels", { machine: machineText(estimate.machine) });
}

/** How the estimate is reckoned, said under it. */
export function noteText(estimate: Estimate): string {
  return t("estimate.note", { epochs: estimate.epochs, factor: estimate.training_factor });
}
