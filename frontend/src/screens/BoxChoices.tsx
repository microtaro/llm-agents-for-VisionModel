// The choices for one line, shared by the reception and the experiment's steward.
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import type { ExperimentNow, ObjectSet, Proposal } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { decideLabel } from "@/lib/decisions";
import { errorText } from "@/lib/errorText";
import { applyBox, declineBox, fitsBudget, proposalEdits } from "@/lib/propose";
import { type Choice, choicesOf, needsConfirmation } from "@/lib/talk";
import { budgetText } from "@/lib/now";
import { textOf } from "@/lib/values";
import { queryClient, useApi } from "@/lib/useApi";
import { useProposalDraft } from "@/lib/viewState";
import { ProposalReply } from "./ProposalReply";

function ActionName({ box }: { box: Proposal }) {
  const [value] = useProposalDraft(box.id);
  const edits = proposalEdits(box, value);
  return t(...decideLabel({ ...box, args: { ...box.args, ...edits } }));
}

function TrialBudget({ experiment }: { experiment: string }) {
  const progress = useApi<ObjectSet<ExperimentNow>>(
    `/v1/experiments/${experiment}/objects/experiment_now`,
  );
  const budget = progress.data?.items[0]?.status.budget;
  return (
    <span className="block text-small">
      {progress.error
        ? errorText(progress.error)
        : budget
          ? t("reply.budget", { used: budgetText(budget) })
          : t("judged.loading")}
    </span>
  );
}

export function BoxChoices({
  boxes,
  chat,
  line,
  onDecided,
}: {
  /** In the order of the offer, including decisions already taken. */
  boxes: Proposal[];
  chat: number | null;
  line?: number;
  onDecided?: (box: Proposal) => void;
}) {
  const [ready, setReady] = useState<Record<string, boolean>>({});
  const [runs, setRuns] = useState<Record<string, number>>({});
  const reportReady = useCallback((id: string, valid: boolean, count: number) => {
    setRuns((old) => (old[id] === count ? old : { ...old, [id]: count }));
    setReady((old) => (old[id] === valid ? old : { ...old, [id]: valid }));
  }, []);
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const [asking, setAsking] = useState<Choice | null>(null);
  const multiple = boxes.length > 1;
  const choices = choicesOf(boxes);
  const waiting = boxes.filter((box) => box.waiting);
  const trials = waiting.filter((b) => b.tool === "trial_run");
  const experiment = trials[0]?.experiment_id;
  const progress = useApi<ObjectSet<ExperimentNow>>(
    trials.length > 1 && experiment ? `/v1/experiments/${experiment}/objects/experiment_now` : null,
  );
  const budget = progress.data?.items[0]?.status.budget;
  const exceeds =
    trials.length > 1 &&
    budget &&
    !fitsBudget(
      budget,
      trials.reduce((sum, b) => sum + (runs[b.id] ?? 0), 0),
    );
  const group = waiting.length < boxes.length ? "rest" : boxes.length === 2 ? "two" : "many";

  // Apply in order. The server rechecks the premise and the line at each step.
  async function choose(choice: Choice, confirmed = false) {
    if (running.current) return;
    const apply = choice.what === "do" || choice.what === "all";
    const selected = choice.boxes;
    if (
      (choice.what === "all" && exceeds) ||
      selected.some((box) => !waiting.some((b) => b.id === box.id) || (apply && !ready[box.id]))
    ) {
      toast.error(t("error.reply_changed"));
      return;
    }
    if (apply && !confirmed && selected.some(needsConfirmation)) {
      setAsking(choice);
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      let last: Proposal | undefined;
      const errors: string[] = [];
      for (const box of selected) {
        try {
          if (apply) last = await applyBox(box, chat, line);
          else await declineBox(box.id, chat, line);
        } catch (reason) {
          errors.push(multiple ? `${box.title} · ${errorText(reason)}` : errorText(reason));
        }
      }
      if (errors.length) toast.error(errors.join("\n"));
      else {
        toast.success(t(apply ? "band.decided" : "band.declined"));
        if (last && selected.length === waiting.length) onDecided?.(last);
      }
    } finally {
      await queryClient.invalidateQueries();
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-choices={line}>
      {boxes.map((box, index) => (
        <ProposalReply
          key={box.id}
          box={box}
          number={multiple ? index + 1 : undefined}
          busy={busy}
          onReady={reportReady}
        />
      ))}
      <ol className="m-0 flex list-none flex-col gap-1 p-0 pointer-coarse:[&_button]:min-h-[44px]">
        {choices.map((choice, index) => {
          const { what, boxes: targets } = choice;
          const apply = what === "do" || what === "all";
          const box = targets[0];
          const disabled =
            busy ||
            (what === "all" && Boolean(exceeds)) ||
            !targets.length ||
            targets.some((b) => !b.waiting || (apply && !ready[b.id]));
          return (
            <li key={index} className="flex flex-wrap items-center gap-1.5">
              <Button
                size="small"
                variant={apply && box?.waiting ? "primary" : undefined}
                className="h-auto min-h-7 max-w-full whitespace-normal py-1 text-left [overflow-wrap:anywhere]"
                data-choice={line ? index + 1 : undefined}
                disabled={disabled}
                onClick={() => void choose(choice)}
              >
                {line && `${index + 1}. `}
                {what === "do" && (
                  <>
                    {multiple && box.waiting && box.tool !== "experiment_create" && (
                      <>{box.title} · </>
                    )}
                    {box.waiting ? (
                      <ActionName box={box} />
                    ) : (
                      textOf(box.changed?.name?.[1]) || box.title
                    )}
                  </>
                )}
                {what === "leave" && t("band.decline")}
                {(what === "all" || what === "none") && t(`reply.${what}.${group}`)}
              </Button>
              {what === "do" && !box.waiting && (
                <span className="text-xs">{t(`work.box.state.${box.state}`)}</span>
              )}
            </li>
          );
        })}
      </ol>
      <span className="text-xs text-muted-foreground">
        {exceeds && <span className="block text-failed">{t("reply.groupExcess")}</span>}
        {multiple && waiting.length < boxes.length && (
          <span className="block">{t("reply.remaining", { count: waiting.length })}</span>
        )}
        {t(line ? "reply.change" : "reply.edit", { agent: t(`agent.${boxes[0].agent}`) })}
      </span>
      {asking && (
        <Confirm
          open
          title={t("reply.confirm")}
          confirm={t("reply.proceed")}
          cancel={t("reply.cancel")}
          onCancel={() => setAsking(null)}
          onConfirm={() => {
            setAsking(null);
            void choose(asking, true);
          }}
        >
          <ul className="list-disc pl-5">
            {asking.boxes.map((box) => (
              <li key={box.id}>
                {box.title} · <ActionName box={box} />
                {box.tool === "trial_run" && box.experiment_id && (
                  <TrialBudget experiment={box.experiment_id} />
                )}
                {box.tool === "trial_adopt" && <b className="block">{t("adopt.confirm.body")}</b>}
              </li>
            ))}
          </ul>
        </Confirm>
      )}
    </div>
  );
}
