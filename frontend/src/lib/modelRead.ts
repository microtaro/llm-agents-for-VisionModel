// The trace records first use, not the edges of a computational graph.
// Keep the module names from the trace and compare only the server's matches.
import { has, t } from "@/i18n";
import {
  containsModule,
  groupSize,
  modelParts,
  moduleBands,
  moduleGroups,
  structureDiff,
  type Layer,
  type LayerGroup,
  type Structure,
} from "./network";

export type RecordedStructure = Structure & {
  about?: { input_size?: unknown };
};

/** A scalar size is not a recorded pair of dimensions. */
export function inputSize(value: unknown): string | null {
  if (typeof value === "number" && value > 0) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim();
  if (Array.isArray(value) && value.length && value.every((n) => typeof n === "number" && n > 0))
    return value.join(" × ");
  return null;
}

export function partName(part: LayerGroup) {
  const key = part.path.endsWith("backbone.body") ? "backbone.body" : part.name;
  if (has(`net.part.${key}`)) return t(`net.part.${key}`);
  if (has(`modelRead.part.${key}`)) return t(`modelRead.part.${key}`);
  if (part.layers.length === 1) {
    const kind = part.layers[0].kind;
    if (has(`modelRead.kind.${kind}`)) return t(`modelRead.kind.${kind}`);
    if (/^\d+$/.test(key)) return kind;
  }
  return part.name;
}

/** A frozen parent covers its children, but not similarly named siblings. */
export function fixedByCode(path: string, fixed?: Set<string>) {
  return !!fixed && Array.from(fixed).some((p) => containsModule(p, path));
}

/** Opening two independent models under the same wrapper must never turn
 * their common prefix into a measured change in a particular component. */
export function modelSections(data: Structure, independent = false) {
  const diff = structureDiff(data);
  const sides = diff.disjoint
    ? [
        { trial: data.base!, name: data.base_model, layers: data.gone, old: true },
        { trial: data.trial, name: data.about?.backbone, layers: data.layers, old: false },
      ]
    : [
        {
          trial: data.trial,
          name: data.about?.backbone,
          layers: data.layers,
          old: false,
        },
      ];
  return sides.map(({ trial, name, layers, old }) => {
    const gone = diff.disjoint ? [] : data.gone;
    const removed = new Set(gone.map((l) => l.path));
    const groups = data.module
      ? moduleGroups(layers, gone, data.module)
      : moduleBands({ ...data, layers, gone });
    // A wide tree still needs a way to reach every first-level module.
    const parts = groups.length
      ? groups
      : gone.length
        ? moduleGroups(layers, gone, data.module)
        : modelParts(layers, data.module);
    const rows = parts.map((part) => {
      if (diff.disjoint || independent)
        return { ...part, state: "unknown" as const, before: 0, after: part.layers.length };
      return { ...part, ...groupSize(part, removed) };
    });
    return { trial, name, old, rows, count: layers.length };
  });
}

export type ModelPart = ReturnType<typeof modelSections>[number]["rows"][number];

/** When an edited part contains several layers, count the actual edits.
 * A mix of additions and removals can have a net size change of zero. */
export function partChanges(part: ModelPart) {
  const additions = part.layers.filter((l) => l.change === "added").length;
  const removals = part.layers.length - part.after;
  const changed = part.layers.filter((l) => l.change === "changed").length;
  return { added: additions, removed: removals, changed };
}

/** An absent shape is common for modules returning lists. */
export function measuredShape(layer: Layer) {
  return layer.out?.length ? layer.out.join(" × ") : t("desk.noShape");
}
