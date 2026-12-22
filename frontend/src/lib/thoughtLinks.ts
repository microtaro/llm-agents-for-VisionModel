// A thought's cited trials and a trial's declared hypothesis are independent facts.
import type { Proposal, Thought, TrialCard } from "@/api/types";
type Plan = Pick<Proposal, "id" | "tool" | "waiting" | "args" | "title">;
type Trial = Pick<TrialCard, "trial" | "thought">;

export function thoughtLinks(thoughts: Thought[], cards: Trial[], boxes: Plan[]) {
  const columns = Array.from(
    new Set([
      ...cards.filter((c) => c.thought != null).map((c) => c.trial),
      ...thoughts.flatMap((t) => t.trials),
    ]),
  ).sort((a, b) => a - b);
  const testing = new Map(cards.map((c) => [c.trial, c.thought]));
  const pending = boxes.filter((p) => p.waiting && p.tool === "trial_run");
  const rows = thoughts.map((thought) => {
    const read = new Set(thought.trials);
    return {
      thought,
      plans: pending.filter((p) => p.args.thought === thought.number),
      links: columns.map((trial) => ({
        trial,
        read: read.has(trial),
        test: testing.get(trial) === thought.number,
      })),
    };
  });
  return { columns, rows };
}
