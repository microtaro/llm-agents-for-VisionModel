// A trial going (annotation's screens/RunBar.tsx, its definition 40.2; definition 10): which and
// how far, what it aims at and what it is compared with, and stop, in one place. Drawn on the
// progress dialog and in the line where the trial was decided. The facts are the server's
// (progress.now), the words lib/now's.
import { useState } from "react";
import { toast } from "sonner";
import type { RunNow, TrialNow } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { useNow } from "@/lib/elapsed";
import { trialShare, trialTexts } from "@/lib/now";
import { stopTrial } from "@/lib/propose";
import { queryClient } from "@/lib/useApi";

export function TrialBar({
  trial,
  runs,
  experimentId,
}: {
  trial: TrialNow;
  /** Its runs going or waiting (progress.now): how far the one going is. */
  runs: RunNow[];
  /** The experiment it is of; none: shown only, with no stop. */
  experimentId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const nowMs = useNow(runs.some((r) => r.state === "running"));
  const [which, aim, base] = trialTexts(trial, runs, nowMs);
  const { share, byTime } = trialShare(trial, runs, nowMs);
  function stop() {
    if (!experimentId) return;
    setBusy(true);
    stopTrial(
      experimentId,
      trial.number,
      t("trial.stop", { trial: trial.number }),
      t("going.reason"),
    )
      .then(() => toast.success(t("trial.stopped", { trial: trial.number })))
      .catch((reason) => toast.error(errorText(reason)))
      .finally(() => {
        setBusy(false);
        void queryClient.invalidateQueries();
      });
  }
  return (
    <div role="status" className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold tabular-nums">{which}</span>
        <span
          aria-hidden="true"
          className="h-1.5 min-w-24 flex-1 overflow-hidden rounded-full bg-track"
        >
          <span className="block h-full bg-processing" style={{ width: `${share * 100}%` }} />
        </span>
        {experimentId && (
          <Button
            size="small"
            className="pointer-coarse:min-h-[44px]"
            disabled={busy}
            onClick={stop}
          >
            {t("trial.stop", { trial: trial.number })}
          </Button>
        )}
      </div>
      {byTime && <p className="m-0 text-xs text-failed">{t("now.trial.byTime")}</p>}
      <p className="m-0 [overflow-wrap:anywhere]">{aim}</p>
      <p className="m-0 text-xs text-muted-foreground">{base}</p>
    </div>
  );
}
