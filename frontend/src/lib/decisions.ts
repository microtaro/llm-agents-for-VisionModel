// What a decision does, as its box shows it (annotation's lib/decisions.ts): the decide button
// named by what it does ("make #3", "change the plan") instead of "decide". Read from the box's
// own preview (the server's box_facts.py), made when the box is made.
import type { AgentInfo, Proposal } from "@/api/types";
import { textOf } from "./values";

/** For t(): a key and its values. */
export type Said = [string, Record<string, string | number>];

/** The decide button's words: what deciding does. */
export function decideLabel(proposal: Pick<Proposal, "tool" | "args" | "preview">): Said {
  const preview = proposal.preview ?? {};
  if (proposal.tool === "experiment_create")
    return ["decision.do.create", { name: textOf(proposal.args.name ?? preview.name) }];
  if (proposal.tool === "trial_adopt")
    return ["decision.do.adopt", { trial: textOf(preview.trial) }];
  if (proposal.tool === "experiment_start") return ["decision.do.start", {}];
  if (proposal.tool === "experiment_stop") return ["decision.do.stop", {}];
  if (proposal.tool === "trial_stop")
    return ["decision.do.stopTrial", { trial: textOf(preview.trial ?? proposal.args.trial) }];
  if (proposal.tool === "trial_run") {
    const seeds = proposal.args.seeds ?? preview.seeds;
    return ["decision.do.trial", { count: Array.isArray(seeds) ? seeds.length : 1 }];
  }
  return ["decision.do.plan", {}];
}

/** Whether a worker of the experiment is answering (its answer may write the plan). */
export function workersAnswering(agents: AgentInfo[]): boolean {
  return agents.some((a) => (a.bound ?? 0) > 0);
}

/** The boxes seen waiting that were withdrawn since: said where the person looks, not only in
 * the worker's talk. */
export function newlyWithdrawn(waiting: Set<string>, proposals: Proposal[]): Proposal[] {
  return proposals.filter((p) => p.state === "withdrawn" && waiting.has(p.id));
}


export function adoptionStart(scored: number[], best: number | null | undefined): number {
  return best != null && scored.includes(best) ? best : scored[scored.length - 1];
}
