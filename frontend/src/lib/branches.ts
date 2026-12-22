// The base is recorded, not inferred from the order of scores. The eye has
// another meaning: a citation at proposal time, not the latest thought.
import type { TrialPath } from "@/api/types";

type Source = Pick<TrialPath, "trial" | "sources"> & { card: Pick<TrialPath["card"], "base"> };
interface Node<T> {
  path: T;
  parent?: Node<T>;
  depth: number;
  leaves: number;
  next: number;
  centre: number;
  reference: boolean;
}

export function branches<T extends Source>(paths: T[], selected: number | undefined) {
  const focus = paths.find((p) => p.trial === selected);
  const cited = new Set(focus?.sources.map((ref) => ref.trial));
  const placed = new Map<number, Node<T>>();
  let columns = 0;
  for (const path of [...paths].sort((a, b) => a.trial - b.trial)) {
    const parent = path.card.base !== null ? placed.get(path.card.base) : undefined;
    const depth = parent ? parent.depth + 1 : 0;
    columns = Math.max(columns, depth + 1);
    placed.set(path.trial, {
      path,
      parent,
      depth,
      leaves: 0,
      next: 0,
      centre: 0,
      reference: cited.has(path.trial),
    });
  }
  // Give siblings distinct contiguous tracks. Parents sit halfway across
  // their subtree. No recursion, even for a long chain of small revisions.
  const nodes = [...placed.values()];
  for (const node of nodes.slice().reverse()) {
    node.leaves ||= 1;
    if (node.parent) node.parent.leaves += node.leaves;
  }
  let tracks = 0;
  for (const node of nodes) {
    node.next = node.parent?.next ?? tracks;
    node.centre = node.next + (node.leaves - 1) / 2;
    if (node.parent) node.parent.next += node.leaves;
    else tracks += node.leaves;
  }
  return { nodes, columns, tracks, focus };
}
