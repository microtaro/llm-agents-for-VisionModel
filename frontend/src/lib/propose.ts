// The decisions a person makes (annotation's lib/propose.ts): a worker's proposal answered where
// it is (its line, the band), or the person's own decision done at once (a decision with no
// proposal; only a worker's box waits for a person).
import { api } from "@/api/client";
import type { BudgetUsed, Decision, Proposal } from "@/api/types";
import { invalidate } from "./useApi";
import { clearProposalDraft, decisionChat, declineDraft, proposalDraft } from "./viewState";

/** What the server takes for a decision (the tool, its arguments, its title). */
export interface DecisionBody {
  tool: Proposal["tool"];
  args: Record<string, unknown>;
  title: string;
  reason: string;
}

/** "?chat=n": the chat a decision is made in, told what came of it; none: the worker's latest. */
function inChat(chat?: number | null, event?: number): string {
  return chat ? `?chat=${chat}${event ? `&event=${event}` : ""}` : "";
}

/** The person decides it: done at once, a decision with no proposal. */
export async function decideNow(
  experimentId: string,
  body: DecisionBody,
  chat: number | null | undefined = decisionChat(experimentId),
): Promise<Decision> {
  const done = await api<Decision>(`/v1/experiments/${experimentId}/decisions${inChat(chat)}`, {
    body,
  });
  invalidate(experimentId);
  return done;
}

/** The person stops one trial (trial_stop): its runs waiting or going stop, the experiment goes
 * on. Pressed where the trial is shown going (annotation's RunBar stop). */
export function stopTrial(experimentId: string, trial: number, title: string, reason: string) {
  return decideNow(experimentId, {
    tool: "trial_stop",
    args: { experiment_id: experimentId, trial },
    title,
    reason,
  });
}

/** The person corrects the plan on the right (plan_set as their own decision, as the steward's
 * box of it would be decided): the steward's proposals that stood on the plan before are
 * withdrawn, it hears the correction in its talk and is woken to make them again (improvements
 * A7: written straight to the plan, nobody woke it and the experiment stood still). */
export function correctPlan(
  experimentId: string,
  content: Record<string, unknown>,
  title: string,
  reason: string,
) {
  return decideNow(experimentId, { tool: "plan_set", args: content, title, reason });
}

/** A worker's proposal answered: decided as it holds, declined, or seen when it can no longer be
 * decided. The same calls wherever it is answered. */
export async function applyBox(
  box: Proposal,
  chat?: number | null,
  event?: number,
): Promise<Proposal> {
  const id = box.id;
  const args = proposalEdits(box, proposalDraft(id));
  const result = await api<Proposal>(`/v1/proposals/${id}/apply${inChat(chat, event)}`, {
    body: Object.keys(args).length ? { args } : {},
  });
  clearProposalDraft(id);
  return result;
}

export async function declineBox(
  id: string,
  chat?: number | null,
  event?: number,
): Promise<unknown> {
  const text = declineDraft(id);
  const result = await api(`/v1/proposals/${id}/decline${inChat(chat, event)}`, {
    body: text ? { text } : {},
  });
  clearProposalDraft(id);
  return result;
}

export function seenBox(id: string): Promise<unknown> {
  return api(`/v1/proposals/${id}/seen`, { body: {} });
}

/** Only a bare option number (including the punctuation a Japanese IME adds). */
export function typedNumber(text: string): number | null {
  const stop = String.fromCharCode(0x3002);
  const ban = String.fromCharCode(0x756a);
  const found = new RegExp(`^([1-9][0-9]*)\\s*[.${stop}${ban}]?$`).exec(
    text.normalize("NFKC").trim(),
  );
  return found ? Number(found[1]) : null;
}

/** The most runs a trial makes, one per seed (the server's trials.TrialInput). */
export const MAX_RUNS = 5;

export function fitsBudget(budget: BudgetUsed, runs: number): boolean {
  return (
    (budget.runs === null || budget.used + runs <= budget.runs) &&
    (budget.hours === null ||
      budget.hours_per_run === null ||
      (budget.going + runs) * budget.hours_per_run <= budget.hours - budget.used_hours)
  );
}

export function availableRuns(budget: BudgetUsed) {
  return Array.from({ length: MAX_RUNS }, (_, i) => i + 1).filter((n) => fitsBudget(budget, n));
}

/** A trial's seeds when a person changes how many runs it makes before deciding it (annotation's
 * rule: a proposal's values are corrected on the right): the proposed seeds kept in their order,
 * more taken after the largest. */
export function seedsFor(proposed: number[], runs: number): number[] {
  const kept = proposed.slice(0, runs);
  let next = Math.max(-1, ...proposed) + 1;
  while (kept.length < runs) kept.push(next++);
  return kept;
}

type EditableProposal = Pick<Proposal, "tool" | "args" | "waiting" | "preview">;

export function runSeeds(box: EditableProposal): number[] | null {
  return box.tool === "trial_run" && box.waiting && !box.preview?.paired_seeds
    ? Array.isArray(box.args.seeds)
      ? (box.args.seeds as number[])
      : [0]
    : null;
}

/** The value shown in the decision button is also sent for a typed answer. */
export function proposalEdits(
  box: EditableProposal,
  draft: string | null,
): Record<string, unknown> {
  if (!box.waiting || draft === null) return {};
  if (box.tool === "experiment_create" && draft !== box.args.name) return { name: draft };
  const proposed = runSeeds(box);
  const runs = Number(draft);
  return proposed &&
    Number.isInteger(runs) &&
    runs > 0 &&
    runs <= MAX_RUNS &&
    runs !== proposed.length
    ? { seeds: seedsFor(proposed, runs) }
    : {};
}
