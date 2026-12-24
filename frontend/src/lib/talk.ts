// The talk and its decisions (annotation's lib/talk.ts): pure functions the left panel and the
// decision band share. A box's author is the worker that made it; the right and the left (whom
// you talk with) are chosen apart.
import type {
  AgentEvent,
  AgentInfo,
  AgentKey,
  ObjectType,
  Proposal,
  QuestionOption,
  Remarked,
  Scoring,
  Shown,
  SnapshotCard,
} from "@/api/types";
import { t } from "@/i18n";
import type { Tab } from "./route";
import { sameObject } from "./shown";
import { remarkedLines, scoringRows } from "./scoring";
import { textOf } from "./values";

/** What the person looks at, sent with the words (the server keeps it on the line). */
export interface LookingAt {
  /** The experiment the right shows (for the library's worker). */
  experiment_id?: string;
  /** The right's tab: the axis looked at. */
  tab?: Tab;
  trial?: number;
  image?: string;
  focus?: {
    kind: "layer" | "history" | "image" | "reason";
    title: string;
    reference: string;
    trial?: number;
  };
  /** The worker whose talk the person came from (a box's author). */
  came_from?: AgentKey;
  /** The set of a type shown on the right. */
  showing?: { type: ObjectType; id?: string; where: Shown["where"]; title: string };
}

/** The corner marks of a worker's button: the count of its things waiting, a trouble mark, the
 * ring while it works. */
export function marksOf(agent: AgentInfo | undefined): {
  count: number;
  trouble: boolean;
  working: boolean;
} {
  if (!agent) return { count: 0, trouble: false, working: false };
  return {
    count: agent.waiting + agent.trouble,
    trouble: agent.trouble > 0,
    working: agent.running + agent.queued > 0,
  };
}

/** Whether a worker's talk has lines the person has not seen (newer than the last seen id). */
export function hasNew(lastId: number | undefined, seenId: number | undefined): boolean {
  return lastId !== undefined && lastId > (seenId ?? 0);
}

/** A worker's first box waiting on the person (waiting, or trouble): where its turn is, in its
 * talk. */
export function turnBoxOf(proposals: Proposal[], agent: AgentKey): Proposal | undefined {
  return proposals.find((p) => p.agent === agent && (p.waiting || p.trouble));
}

/** A plan item's value in words: a number or words as they are, a map as "key value" pairs. */
export function itemText(value: unknown): string {
  if (value === null || value === undefined || value === "") return t("plan.none");
  if (typeof value === "object")
    return Object.entries(value as Record<string, unknown>)
      .map(([key, v]) => `${key} ${textOf(v)}`)
      .join(t("text.list"));
  return textOf(value);
}

/** A plan item's value in words: the scope by its words, the rest as itemText. */
/** The plan's items in the order a person reads them (the server's plans.ITEMS, the order its
 * steward asks them). */
export const PLAN_ITEMS = [
  "goal",
  "target",
  "policy",
  "limits",
  "budget",
  "scope",
  "machine",
] as const;

export function planValueText(item: string, value: unknown): string {
  if (value === null) return t("plan.none");
  if (item === "scope" && typeof value === "object") {
    const scope = value as { way: string; changeable?: string[]; reporting?: string };
    const cadence = scope.reporting
      ? " · " + t("desk.cadence", { mode: t(`desk.mode.${scope.reporting}`) })
      : "";
    if (scope.way !== "delegated") return t("plan.scope.consult") + cadence;
    const left = scope.changeable ?? [];
    return (
      (left.length
        ? t("plan.scope.delegated", {
            items: left.map((v) => t(`plan.changeable.${v}`)).join(t("text.list")),
          })
        : t("plan.scope.delegatedNothing")) + cadence
    );
  }
  // The samples are drawn under the plan (figure plan_samples); here only how many.
  if (item === "samples" && Array.isArray(value))
    return t("plan.samples.count", { count: value.length });
  if (item === "leave_out" && Array.isArray(value))
    return value.length ? value.join(t("text.list")) : t("plan.leaveOut.nothing");
  if (item === "machine" && typeof value === "string")
    return value === "local" ? t("plan.machine.local") : t("plan.machine.named", { name: value });
  if (item === "target" && typeof value === "number") return t("plan.target.value", { value });
  if (item === "budget" && typeof value === "object" && value !== null) {
    const budget = value as { runs?: number | null; hours?: number | null };
    const parts = [];
    if (budget.runs != null) parts.push(t("plan.budget.value", { runs: budget.runs }));
    if (budget.hours != null) parts.push(t("plan.budget.hours", { hours: budget.hours }));
    return parts.join(t("text.list"));
  }
  if (item === "policy" && typeof value === "object") {
    const candidates = (value as { candidates?: string[] }).candidates ?? [];
    return candidates.length === 1
      ? t("plan.policy.fixed", { model: candidates[0] })
      : t("plan.policy.compare", {
          count: candidates.length,
          candidates: candidates.join(t("text.list")),
        });
  }
  if (item === "limits" && typeof value === "object") {
    const limits = value as { latency_ms?: number | null; memory_mb?: number | null };
    const said = [
      limits.latency_ms != null && t("plan.limits.latency", { value: limits.latency_ms }),
      limits.memory_mb != null && t("plan.limits.memory", { value: limits.memory_mb }),
    ].filter(Boolean);
    return said.length ? said.join(t("text.list")) : t("plan.none");
  }
  return itemText(value);
}

/** What choosing an option writes in the plan, in words (none: the empty string). */
export function optionPlanText(plan: Record<string, unknown> | null | undefined): string {
  return Object.entries(plan ?? {})
    .map(([item, value]) =>
      t("plan.option.writes", { item: t(`plan.item.${item}`), value: planValueText(item, value) }),
    )
    .join(t("text.list"));
}

/** The lines of a band's "after": [key, values] for t(), from the box's preview (the server's
 * box_facts). */
export function afterOf(proposal: Proposal): [string, Record<string, string | number>][] {
  const preview = proposal.preview ?? {};
  if (proposal.tool === "trial_run") {
    const changes = preview.changes as { changed_lines?: number } | null | undefined;
    const seeds = Array.isArray(preview.seeds) ? preview.seeds.length : 1;
    // The first trial starts the experiment and fixes its plan: the plan it fixes, item by item.
    const starts = (preview.starts as { plan?: Record<string, unknown> } | undefined)?.plan;
    return [
      preview.base
        ? ["band.after.trial", { base: textOf(preview.base), lines: changes?.changed_lines ?? 0 }]
        : ["band.after.trialFirst", { lines: textOf(preview.program_lines) }],
      ["band.after.aim", { aim: textOf(preview.aim) }],
      preview.paired_seeds && Array.isArray(preview.seeds)
        ? ["band.after.paired", { seeds: preview.seeds.join(", ") }]
        : ["band.after.seeds", { count: seeds }],
      ...(Array.isArray(preview.prepare_models)
        ? [
            (preview.prepare_models.length
              ? ["band.after.prepare", { models: preview.prepare_models.join(", ") }]
              : ["band.after.noWeights", {}]) as [string, Record<string, string>],
          ]
        : []),
      ...(starts
        ? [
            ["band.after.starts", {}] as [string, Record<string, string>],
            // In the order a person reads the plan (the preview is kept with its keys sorted).
            ...PLAN_ITEMS.filter((item) => item in starts).map(
              (item): [string, Record<string, string>] => [
                "band.after.startsRow",
                { label: t(`plan.item.${item}`), value: planValueText(item, starts[item]) },
              ],
            ),
          ]
        : []),
    ];
  }
  if (proposal.tool === "experiment_start" || proposal.tool === "experiment_stop") {
    const reasons = Array.isArray(preview.reasons) ? preview.reasons.map(textOf) : [];
    return [
      reasons.length
        ? [
            "band.after.reasons",
            { reasons: reasons.map((r) => t(`going.code.${r}`)).join(t("text.list")) },
          ]
        : ["band.after.goes", {}],
      ["band.after.activeRuns", { count: Number(preview.active_runs ?? 0) }],
    ];
  }
  if (proposal.tool === "trial_stop")
    return [
      [
        "band.after.stopTrial",
        {
          trial: textOf(preview.trial),
          aim: textOf(preview.aim),
          count: Number(preview.active_runs ?? 0),
        },
      ],
      ["band.after.goesOn", {}],
    ];
  if (proposal.tool === "trial_adopt")
    return [
      [
        "band.after.adopt",
        {
          trial: textOf(preview.trial),
          run: textOf(preview.run),
          metric: textOf(preview.metric),
          value: typeof preview.val_select === "number" ? preview.val_select.toFixed(3) : "—",
        },
      ],
      ["band.after.adoptOnce", {}],
    ];
  if (proposal.tool === "experiment_create") {
    const from = preview.from as { number?: number; name?: string } | undefined;
    const scoring = preview.scoring as Scoring | undefined;
    const remarked = (preview.remarked ?? []) as Remarked[];
    return [
      from
        ? [
            "band.after.variation",
            { name: textOf(preview.name), from: `#${from.number} ${from.name ?? ""}` },
          ]
        : ["band.after.experiment", { name: textOf(preview.name) }],
      // How its runs will be scored, as values in words: decided with it, kept until it ends.
      ...(scoring
        ? [
            ["band.after.scoring", {}] as [string, Record<string, string>],
            ...scoringRows(scoring, preview.snapshot as SnapshotCard | undefined).map(
              ([label, value]): [string, Record<string, string>] => [
                "band.after.scoringRow",
                { label, value },
              ],
            ),
          ]
        : []),
      // The models already on the snapshot by this scoring: whether to train again is decided here.
      ...(remarked.length
        ? [
            ["band.after.remarked", {}] as [string, Record<string, string>],
            ...remarkedLines(remarked).map((line): [string, Record<string, string>] => [
              "band.after.remarkedRow",
              { line },
            ]),
          ]
        : []),
    ];
  }
  const changes = (preview.changes ?? {}) as Record<string, [unknown, unknown]>;
  return Object.entries(changes).map(([item, [before, after]]) => [
    "band.after.plan",
    {
      item: t(`plan.item.${item}`),
      before: planValueText(item, before),
      after: planValueText(item, after),
    },
  ]);
}

/** Why the server withdrew a waiting box, as [key, values] for t(), by name: the plan written
 * again, or what it named gone. */
export function withdrawnWhy(
  outcome: Record<string, unknown> | null | undefined,
): [string, Record<string, string>] {
  const cause = (outcome?.cause ?? null) as { kind?: string } | null;
  switch (cause?.kind) {
    case "passed":
      return ["withdrawn.cause.passed", {}];
    case "plan":
      return ["withdrawn.cause.plan", {}];
    case "thought":
      return ["withdrawn.cause.thought", {}];
    case "gone":
      return ["withdrawn.cause.gone", {}];
    case "trial_ended":
      return ["withdrawn.cause.trial_ended", {}];
    case "experiment_ended":
      return ["withdrawn.cause.experiment_ended", {}];
    default:
      return ["withdrawn.cause.unknown", {}];
  }
}

/** What a sent line was written looking at (null: nothing kept). */
export function lookingOf(event: AgentEvent): LookingAt | null {
  const looking = event.data?.looking_at as LookingAt | undefined;
  return looking && (looking.tab || looking.trial || looking.image || looking.showing)
    ? looking
    : null;
}

/** A line's link to what it showed, counted in what the right shows: one thing pointed at with
 * no count, anything else as things. */
export function showLinkWords(shown: Shown): string {
  const title = shown.title || t(`object.${shown.type}`);
  if (shown.id) return t("side.show.one", { title });
  return t("side.show", { title, count: shown.count });
}

/** A question's words, as the worker wrote them. */
export function questionText(event: AgentEvent): string {
  return event.text;
}

/** An option's words as the screen shows them (and as the person's line says them when
 * chosen). */
export function optionWords(option: QuestionOption): string {
  return option.label;
}

/** A checked object selection already present on the human line. */
export function shownSubject(looking?: LookingAt | null): Shown | null {
  const ref = looking?.showing;
  if (!ref) return null;
  return { ...ref, id: ref.id ?? null, count: 1 };
}

/** A draft is bound to the selected object, independent of labels and query order. */
export function sameSubject(a: LookingAt | null | undefined, b: LookingAt | null | undefined) {
  return (
    a?.focus?.kind === b?.focus?.kind &&
    a?.focus?.reference === b?.focus?.reference &&
    a?.focus?.trial === b?.focus?.trial &&
    sameObject(a?.showing, b?.showing) &&
    (a?.image ?? null) === (b?.image ?? null)
  );
}

/** What the right showed, in words: the tab, the trial, the image, the set. */
export function rightWords(looking: LookingAt): string {
  return [
    looking.tab ? t(`tab.${looking.tab}`) : "",
    looking.trial &&
    looking.focus?.kind !== "layer" &&
    looking.showing?.type !== "trial_changes" &&
    !(
      looking.showing?.type === "thought" &&
      looking.showing.where.curve_call &&
      looking.showing.where.step != null
    ) &&
    (looking.showing?.type !== "figure" || !!looking.showing.where.module)
      ? t("trial.number", { number: looking.trial })
      : "",
    looking.focus?.kind === "image"
      ? looking.focus.title
      : looking.image && looking.showing?.type === "trial_path"
        ? t("change.example", { image: looking.image.slice(0, 8) })
        : (looking.image?.replace(/^([a-f0-9]{8})[a-f0-9]{56}$/, "$1…") ?? ""),
    looking.focus && looking.focus.kind !== "image"
      ? looking.focus.title
      : looking.showing?.where.module
        ? String(looking.showing.where.module)
        : looking.showing?.type === "trial_compare" &&
            looking.showing.where.a &&
            looking.showing.where.b
          ? [
              t("compare.order", {
                a: String(looking.showing.where.a),
                b: String(looking.showing.where.b),
              }),
              t(looking.showing.where.cost === "memory_mb" ? "path.memory" : "path.latency"),
              looking.showing.where.by_size === true || looking.showing.where.by_size === "true"
                ? t("pair.sizes")
                : "",
            ]
              .filter(Boolean)
              .join(" · ")
          : looking.showing?.type === "trial_changes"
            ? [
                t("change.link", {
                  before: String(looking.showing.where.against),
                  after: String(looking.showing.where.trial),
                }),
                looking.showing.where.seed != null
                  ? t("learn.seed", { seed: String(looking.showing.where.seed) })
                  : "",
              ]
                .filter(Boolean)
                .join(" · ")
            : (looking.showing?.type === "trial_path" || looking.showing?.type === "data_facts") &&
                looking.tab
              ? ""
              : (looking.showing?.title ?? ""),
  ]
    .filter((v, i, all) => Boolean(v) && all.indexOf(v) === i)
    .join(" · ");
}

/** The cursor into the left's field, where the person writes to the worker (an option's
 * "other", a band pointing to the talk). */
export function focusAsk() {
  document.querySelector<HTMLTextAreaElement>("[data-ask]")?.focus();
}

/** The history's words: the chats besides the one open; with none, the word alone. */
export function historyWords(chats: { id: number }[], current: number | null): string {
  const past = chats.filter((c) => c.id !== current).length;
  return past ? t("side.chat.history", { count: past }) : t("side.chat.historyNone");
}

/** A line telling what became of a box (decided, declined, failed, withdrawn) whose card is in
 * the same talk: the card says it as its record, so the line is not shown there. A talk without
 * the card (the one it was handed from) keeps it. */
export function toldByCard(event: AgentEvent, carded: Map<string, number>): boolean {
  const note = event.kind === "note" ? event.data?.note : null;
  const id = event.data?.proposal_id;
  return (
    typeof note === "string" &&
    note.startsWith("box_") &&
    note !== "box_made" &&
    typeof id === "string" &&
    carded.has(id)
  );
}

/** An older mention links to the line that offered the proposal. Only a new offer moves it. */
export function answeredIn(lines: Pick<AgentEvent, "id" | "data">[]): Map<string, number> {
  const owners = new Map<string, number>();
  for (const { id, data } of lines) {
    if (!Array.isArray(data?.proposal_ids)) continue;
    for (const key of data.proposal_ids) {
      if (!owners.has(key) || (Array.isArray(data.offer_ids) && data.offer_ids.includes(key)))
        owners.set(key, id);
    }
  }
  return owners;
}

export interface Choice {
  what: "do" | "leave" | "all" | "none";
  boxes: Proposal[];
}

/** Keep the original slots. Only the two collective choices shrink as decisions are made. */
export function choicesOf(boxes: Proposal[]): Choice[] {
  if (boxes.length === 1)
    return [
      { what: "do", boxes },
      { what: "leave", boxes },
    ];
  const waiting = boxes.filter((box) => box.waiting);
  return [
    ...boxes.map((box): Choice => ({ what: "do", boxes: [box] })),
    { what: "all", boxes: waiting },
    { what: "none", boxes: waiting },
  ];
}

export function needsConfirmation(box: Proposal): boolean {
  return ["trial_adopt", "trial_run", "trial_stop", "experiment_stop"].includes(box.tool);
}
