// The recording contains module paths in order of first use, with no graph edges.
import type { ModelAbout } from "./figures";
import { sourceLines, type Program } from "./program";

export type Layer = {
  path: string;
  kind: string;
  params: number;
  out?: (number | string)[];
  change?: "added" | "changed" | "same" | null;
  previous?: Layer;
  position?: number;
  base_position?: number;
  base_path?: string;
  declaration?: { inputs: number; outputs: number; line: number; code: string };
};

export interface Structure {
  trial: number;
  module?: string;
  about?: Partial<ModelAbout>;
  base_model?: string | null;
  base: number | null;
  layers: Layer[];
  gone: Layer[];
  params: number;
  base_params: number | null;
  missing?: string;
}

export type LayerGroup = {
  key: string;
  name: string;
  path: string;
  layers: Layer[];
  state: "removed" | "added" | "changed" | "same" | "mixed" | "unknown";
};

export function structureDiff(data: Structure) {
  const added = data.layers.filter((l) => l.change === "added");
  const changed = data.layers.filter((l) => l.change === "changed");
  const same = data.layers.filter((l) => l.change === "same");
  const removed = data.gone;
  return {
    added,
    changed,
    same,
    removed,
    previous: same.length + changed.length + removed.length,
    total: data.layers.length,
    // Two sets with no common names cannot be aligned layer by layer.
    disjoint: removed.length > 0 && added.length > 0 && !same.length && !changed.length,
    changes: added.length + changed.length + removed.length,
  };
}

/** Collapse repeated namespaces and keep each changed path reachable. Group names
 * are taken from the exported module. Numeric indices stay in their original order. */
export function moduleGroups(layers: Layer[], removed: Layer[], parent = ""): LayerGroup[] {
  const prefix = parent ? parent + "." : "";
  const byPath = new Map<string, LayerGroup>();
  for (const [entries, gone] of [
    [layers, false],
    [removed, true],
  ] as const) {
    for (const layer of entries) {
      if (!layer.path.startsWith(prefix)) continue;
      const name = layer.path.slice(prefix.length).split(".")[0];
      const path = prefix + name;
      const state = gone ? "removed" : (layer.change ?? "unknown");
      const group = byPath.get(path) ?? { key: path, name, path, layers: [], state };
      group.layers.push(layer);
      if (group.state !== state) group.state = "mixed";
      byPath.set(path, group);
    }
  }
  const groups = Array.from(byPath.values());
  for (const group of groups) {
    const first = group.layers[0].path.split(".");
    for (let at = group.path.split(".").length; at < first.length; at++) {
      const path = first.slice(0, at + 1).join(".");
      if (!group.layers.every((l) => l.path === path || l.path.startsWith(path + "."))) break;
      group.path = path;
      group.name = first[at];
    }
  }
  return groups;
}

/** Each side of a replacement has its own top-level hierarchy. Unwrap a
 * single container (e.g. "model") only when no leaves would be dropped. */
export function modelParts(layers: Layer[], parent = "") {
  const roots = moduleGroups(layers, [], parent);
  if (roots.length !== 1 || layers.length < 2) return roots;
  const parts = moduleGroups(layers, [], roots[0].path);
  return parts.reduce((n, g) => n + g.layers.length, 0) === layers.length ? parts : roots;
}

export function groupSize(group: LayerGroup, removed: Set<string>) {
  const after = group.layers.filter((l) => !removed.has(l.path)).length;
  const before = group.layers.filter(
    (l) => removed.has(l.path) || (l.change != null && l.change !== "added"),
  ).length;
  return { before, after };
}

/** Consecutive first-use observations. An equal shape does not imply an edge. */
export function outputGroups(layers: Layer[]) {
  const groups: { shape: string; layers: Layer[] }[] = [];
  for (const layer of layers) {
    const shape = layer.out?.join(" × ") ?? "—";
    const previous = groups.at(-1);
    if (previous?.shape === shape) previous.layers.push(layer);
    else groups.push({ shape, layers: [layer] });
  }
  return groups;
}

/** Compare the two trailing axes of recorded 4-D tensors at the same scale.
 * Leave unrecorded / variable shapes blank, including a pooling layer returning a list. */
export function outputSizes(groups: ReturnType<typeof outputGroups>) {
  const sizes = groups.map(({ layers }) => {
    const out = layers[0].out;
    if (out?.length !== 4) return null;
    const [, , height, width] = out;
    return typeof width === "number" && width > 0 && typeof height === "number" && height > 0
      ? { width, height }
      : null;
  });
  const max = Math.max(0, ...sizes.map((s) => (s ? Math.max(s.width, s.height) : 0)));
  if (!max || new Set(sizes.map((s) => s && s.width + "×" + s.height).filter(Boolean)).size < 2)
    return [];
  return sizes.map((s) => s && { width: s.width / max, height: s.height / max });
}

/** Keep the largest legible enclosing module on screen when inspecting a
 * single layer. Only use shapes actually observed in the same trial. */
export function surroundingLayers(layers: Layer[], path: string) {
  const parts = path.split(".");
  for (let depth = 1; depth < parts.length; depth++) {
    const prefix = parts.slice(0, depth).join(".");
    const candidates = layers.filter((l) => containsModule(prefix, l.path));
    if (candidates.length > 32 || candidates.length < 2 || !candidates.some((l) => l.path === path))
      continue;
    const shapes = outputGroups(candidates);
    if (shapes.length <= 8) return shapes;
  }
  return [];
}

/** A module present only before a replacement belongs to the earlier trial.
 * Keep the trial of origin with the shapes, including while the whole model loads. */
export function moduleOutputs(data: Structure, whole?: Structure) {
  const removed = !data.layers.length && !!data.gone.length && data.base != null;
  const layers = removed ? data.gone : data.layers;
  const trial = removed ? data.base! : data.trial;
  const single = data.layers.length + data.gone.length === 1;
  const groups = !data.module
    ? []
    : single && whole && !whole.missing
      ? surroundingLayers(removed ? networkOrder(whole).before : whole.layers, data.module)
      : layers.length > 1 && layers.length <= 32
        ? outputGroups(layers)
        : [];
  return { trial, layers, removed, groups };
}

export function containsModule(path: string, child?: string) {
  return child === path || !!child?.startsWith(path + ".");
}

export function layerShape(layer: Layer) {
  return [layer.kind, layer.out?.join(" × "), layer.params.toLocaleString()]
    .filter(Boolean)
    .join(" · ");
}

/** Comparison bands by recorded module prefix. Only split a dominant wrapper
 * while the resulting groups are still small enough to scan. */
export function moduleBands(data: Structure) {
  let groups = moduleGroups(data.layers, data.gone);
  for (let depth = 0; depth < 4; depth++) {
    const largest = groups.reduce<LayerGroup | undefined>(
      (best, g) => (!best || g.layers.length > best.layers.length ? g : best),
      undefined,
    );
    if (
      !largest ||
      largest.layers.length < 2 ||
      // Keep a shared body intact when the edit is outside that body.
      (largest.state === "same" &&
        largest.layers.length > 8 &&
        groups.some((g) => g.state !== "same")) ||
      largest.layers.length * 2 < data.layers.length + data.gone.length
    )
      break;
    const more = moduleGroups(data.layers, data.gone, largest.path);
    if (
      more.length < 2 ||
      more.length + groups.length > 8 ||
      more.reduce((n, g) => n + g.layers.length, 0) !== largest.layers.length
    )
      break;
    groups = groups.flatMap((g) => (g === largest ? more : [g]));
  }
  // Large sets are still navigable in the hierarchy below.
  if (groups.length > 8) return [];
  const gone = new Set(data.gone.map((l) => l.path));
  return groups.map((g) => ({ ...g, ...groupSize(g, gone) }));
}

/** Program settings are explicit declarations, not measurements. Never
 * infer a default for a field that is absent on either side of the edit. */
export function programChanges(program: Program) {
  const edits = program.edits ?? [];
  const fixed = new Set(edits.flatMap((edit) => edit.network?.frozen ?? []));
  const settings = edits.filter((e) => e.kind !== "model" && e.kind !== "layer");
  return { fixed, settings };
}

/** Show the call only when the recorded layer has a unique matching declaration.
 * Read the new side of the diff, never stitch it to the removed lines. */
export function layerCalls(program: Program, layer: Layer) {
  const declaration = layer.declaration;
  if (!declaration) return [];
  const matching = program.edits?.filter(
    (e) =>
      e.field === layer.path &&
      e.network?.after.some(
        (block) => block.line === declaration.line && block.code === declaration.code,
      ),
  );
  if (matching?.length !== 1) return [];
  const lines = sourceLines(program.lines);
  return matching[0].network!.sites.map(({ method, line, code }) => {
    const nearby = lines.filter((l) => l.line != null && l.line >= line - 3 && l.line <= line + 1);
    return {
      method,
      line,
      rows: nearby.some((l) => l.line === line) ? nearby : [{ line, text: code }],
    };
  });
}

/** A location in the first-use record. A gap is not a continuous span. */
export function layerSpan(layers: Layer[]) {
  const ids = layers.map((l) => l.position);
  if (ids.length === 0 || ids.some((n, i) => n == null || n !== ids[0]! + i)) return;
  return ids.length === 1 ? "#" + ids[0] : "#" + ids[0] + "–" + ids.at(-1);
}

export type MarkedLayer = Layer & { state: "changed" | "added" | "removed" | "same" };

/** Keep both orders. Removed layers keep their actual places in the earlier run. */
export function networkOrder(data: Structure) {
  const after: MarkedLayer[] = data.layers.map((layer) => ({
    ...layer,
    state: layer.change ?? "same",
  }));
  const before: MarkedLayer[] = data.gone.map((l) => ({ ...l, state: "removed" }));
  for (const l of data.layers) {
    if (l.change !== "same" && l.change !== "changed") continue;
    before.push({
      ...(l.previous ?? l),
      // The active path always opens the correct module in the current structure.
      path: l.path,
      base_path: l.base_path,
      position: l.base_position ?? l.previous?.position,
      state: l.change,
    });
  }
  before.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
  const max = Math.max(1, ...before.map((l) => l.params), ...after.map((l) => l.params));
  return { before, after, max };
}

export function barHeight(n: number, max: number) {
  return n === 0 ? 0 : (100 * Math.log1p(n)) / Math.log1p(max);
}

export function layerIndex(x: number, width: number, count: number) {
  return Math.min(count - 1, Math.max(0, Math.floor((x / width) * count)));
}
