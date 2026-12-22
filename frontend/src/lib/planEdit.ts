
/** The items corrected here, in the plan's order. */
export const EDITABLE = ["target", "limits", "budget", "scope", "machine"] as const;
export type EditableItem = (typeof EDITABLE)[number];

/** Whether a plan item is corrected on the right. */
export function isEditable(item: string): item is EditableItem {
  return (EDITABLE as readonly string[]).includes(item);
}

/** How a model is trained, what a worker may change in the trials left to it (the server's
 * plans.CHANGEABLE); which models are used is the plan's models. */
export const CHANGEABLE = [
  "input_size",
  "epochs",
  "augmentation",
  "optimizer",
  "network",
  "loss",
  "sampling",
] as const;

export type Edit =
  | { item: "target"; none: boolean; text: string }
  | { item: "limits"; latency: string; memory: string }
  | { item: "budget"; none: boolean; runs: string; hours: string }
  | {
      item: "scope";
      way: "consult" | "delegated";
      chosen: string[];
      reporting?: "auto" | "trial" | "stop";
    }
  | { item: "machine"; machine: string };

const text = (value: unknown) => (typeof value === "number" ? String(value) : "");

/** The form a person corrects, from the item's value now. */
export function editOf(item: EditableItem, value: unknown): Edit {
  switch (item) {
    case "target":
      return { item, none: value === null, text: text(value) };
    case "limits": {
      const limits = (value ?? {}) as { latency_ms?: number; memory_mb?: number };
      return { item, latency: text(limits.latency_ms), memory: text(limits.memory_mb) };
    }
    case "budget": {
      const budget = (value ?? {}) as { runs?: number | null; hours?: number | null };
      return { item, none: value === null, runs: text(budget.runs), hours: text(budget.hours) };
    }
    case "scope": {
      const scope = (value ?? {}) as {
        way?: string;
        changeable?: string[];
        reporting?: "auto" | "trial" | "stop";
      };
      return {
        item,
        way: scope.way === "delegated" ? "delegated" : "consult",
        chosen: scope.changeable ?? [],
        reporting: scope.reporting,
      };
    }
    case "machine":
      return { item, machine: typeof value === "string" ? value : "local" };
  }
}

/** The value the form decides, or what is wrong with it (a key of the screen's words). */
export function valueOfEdit(edit: Edit): { value: unknown } | { problem: string } {
  const number = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
  switch (edit.item) {
    case "target": {
      if (edit.none) return { value: null };
      const n = number(edit.text);
      return n > 0 && n <= 1 ? { value: n } : { problem: "planEdit.problem.target" };
    }
    case "limits": {
      const limits: Record<string, number> = {};
      for (const [key, s] of [
        ["latency_ms", edit.latency],
        ["memory_mb", edit.memory],
      ] as const) {
        if (s.trim() === "") continue;
        const n = number(s);
        if (!(n > 0)) return { problem: "planEdit.problem.limit" };
        limits[key] = n;
      }
      return { value: limits };
    }
    case "budget": {
      if (edit.none) return { value: null };
      const budget: { runs?: number; hours?: number } = {};
      if (edit.runs.trim() !== "") {
        const n = number(edit.runs);
        if (!(Number.isInteger(n) && n >= 1)) return { problem: "planEdit.problem.budget" };
        budget.runs = n;
      }
      if (edit.hours.trim() !== "") {
        const h = number(edit.hours);
        if (!(h > 0)) return { problem: "planEdit.problem.hours" };
        budget.hours = h;
      }
      return Object.keys(budget).length
        ? { value: budget }
        : { problem: "planEdit.problem.budget" };
    }
    case "scope":
      // What may be changed is only for trials left to the worker (the server refuses it
      // with consult); kept in the server's order.
      return {
        value: {
          way: edit.way,
          ...(edit.reporting ? { reporting: edit.reporting } : {}),
          changeable:
            edit.way === "delegated" ? CHANGEABLE.filter((c) => edit.chosen.includes(c)) : [],
        },
      };
    case "machine":
      return { value: edit.machine };
  }
}
