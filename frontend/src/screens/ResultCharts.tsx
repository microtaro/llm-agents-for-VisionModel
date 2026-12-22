// Open a chart for the trial in view. Asking for a chart of one trial must never
// silently draw the best trial, or require computing every other figure first.
import { useState } from "react";
import type { TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { figureTitle, useTaskAxes } from "@/lib/figures";
import { go } from "@/lib/route";
import { ShownFigures } from "./FigureView";

export function ResultCharts({
  experimentId,
  paths,
  trial,
  inNote = false,
}: {
  experimentId: string;
  paths: TrialPath[];
  trial: number;
  inNote?: boolean;
}) {
  const [history, setHistory] = useState(false);
  const axes = useTaskAxes(experimentId);
  const active = paths.find((p) => p.trial === trial);
  if (!active) return null;
  const curves = ["trials_curve", "trials_training"];
  const trained = paths.some((p) => p.measured && !p.measured.untrained);
  const options = (active.figures ?? []).filter((name) => {
    if (curves.includes(name)) return trained;
    if (name === "trial_fit" && active.measured?.untrained) return false;
    return !name.startsWith("trial_") || !!active.measured;
  });
  if (active.card.expected_images) options.push("trial_expected");
  const one = options.filter((name) => name.startsWith("trial_"));
  const each = options.filter((name) => !one.includes(name));
  const links = (names: string[], specific: boolean) =>
    names.map((name) => {
      const where = { name, ...(specific ? { trial } : {}) };
      return (
        <Button
          key={name}
          size="small"
          data-plot={name}
          className="whitespace-normal text-small"
          onClick={() =>
            go({ screen: "objects", experimentId, type: "figure", id: null, where, title: "" })
          }
        >
          {figureTitle({ name }, axes)}
        </Button>
      );
    });
  return (
    <details data-charts="" open={inNote || undefined}>
      <summary className="cursor-pointer text-small text-action">{t("summary.results")}</summary>
      <div className="mt-2 flex flex-col gap-2">
        {one.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <b className="text-small">{t("trial.number", { number: trial })}</b>
            {links(one, true)}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <b className="text-small">{t("summary.all")}</b>
          {links(each, false)}
        </div>
        <details onToggle={(evt) => setHistory(evt.currentTarget.open)}>
          <summary className="cursor-pointer text-small text-action">
            {t("figure.shownTitle")}
          </summary>
          {history && <ShownFigures experimentId={experimentId} axis="results" />}
        </details>
      </div>
    </details>
  );
}
