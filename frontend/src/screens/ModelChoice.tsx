import { useState } from "react";
import { toast } from "sonner";
import type { PlanState, ShelfModel } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t, useLang } from "@/i18n";
import { errorText } from "@/lib/errorText";
import {
  canDecide,
  FOLDED,
  licenseName,
  MAX_CANDIDATES,
  modelGroups,
  modelsWay,
  toggled,
} from "@/lib/modelChoice";
import { correctPlan } from "@/lib/propose";
import { queryClient } from "@/lib/useApi";

interface Policy {
  candidates?: string[];
  why?: string | null;
}

function facts(m: ShelfModel) {
  return t("choice.facts", {
    params: m.params_m,
    published: t(`shelf.score.${m.score_of}`, { score: m.score }),
    px: m.px,
    license: licenseName(m.license),
  });
}

/** One model to mark in the window: its name, what it is and its facts. */
function ModelRow({
  model,
  marked,
  agents,
  toggle,
}: {
  model: ShelfModel;
  marked: boolean;
  agents: boolean;
  toggle: () => void;
}) {
  const lang = useLang();
  return (
    <li>
      <label
        className={`flex cursor-pointer items-start gap-2.5 rounded-md border px-3 py-2 ${marked ? "border-primary bg-surface" : "border-line"}`}
      >
        <input type="checkbox" checked={marked} onChange={toggle} className="mt-1 accent-primary" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold [overflow-wrap:anywhere]">{model.name}</span>
            {agents && (
              <span className="rounded-sm bg-draft px-1.5 text-xs">{t("choice.agents")}</span>
            )}
          </span>
          <span className="text-small">{model.note?.[lang]}</span>
          <span className="text-xs text-muted-foreground" title={model.license}>
            {facts(model)}
          </span>
        </span>
      </label>
    </li>
  );
}

/** The policy row's value: the candidates, one a line with their facts, and the steward's why. */
export function PolicyValue({
  models,
  item,
  task,
}: {
  models: ShelfModel[];
  item: PlanState["items"][number];
  task: string;
}) {
  const written = item.value as Policy | null;
  const named = written?.candidates ?? [];
  return (
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
      {item.status !== "open" && (
        <span>
          {t(`choice.marked.${modelsWay(named)}`, {
            model: named[0] ?? "",
            count: named.length,
            candidates: named.join(t("text.list")),
          })}
        </span>
      )}
      <details className="min-w-0 open:basis-full">
        <summary className="cursor-pointer text-small text-action">
          {t(written?.why ? "overview.why" : "overview.models")}
        </summary>
        <ul className="m-0 flex list-none flex-col gap-0.5 px-0 py-1">
          {named.map((name) => {
            const model = models.find((m) => m.name === name);
            return (
              <li key={name} className="flex flex-wrap items-baseline gap-x-3 text-small">
                <b>{name}</b>
                {model && (
                  <span className="text-xs text-muted-foreground" title={model.license}>
                    {facts(model)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
        {written?.why && <p className="my-1 text-small">{t("choice.why", { why: written.why })}</p>}
        <span className="text-xs text-muted-foreground">
          {t("choice.summary", { task: t(`task.${task}`), count: models.length })}
        </span>
      </details>
    </div>
  );
}

/** The button by the policy row and the window it opens to choose the models. */
export function ModelChoice({
  experimentId,
  models,
  item,
  started,
}: {
  experimentId: string;
  /** The experiment's task's usable models (type model in the experiment). */
  models: ShelfModel[];
  /** The plan's policy item with who wrote it (plans.state). */
  item: PlanState["items"][number];
  started: boolean;
}) {
  const written = item.value as Policy | null;
  const [candidates, setCandidates] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = modelGroups(models);
  const order = groups.flatMap((g) => g.models.map((m) => m.name));
  const agents = !started && item.status === "agent" ? (written?.candidates ?? []) : [];
  const marked = candidates ?? [];
  const decide = () => {
    setBusy(true);
    correctPlan(
      experimentId,
      { policy: { candidates: marked } },
      t("planEdit.decision", { item: t("plan.item.policy") }),
      t("going.reason"),
    )
      .then(() => {
        toast.success(t("choice.decided"));
        setCandidates(null);
        void queryClient.invalidateQueries();
      })
      .catch((reason: unknown) => toast.error(errorText(reason)))
      .finally(() => setBusy(false));
  };
  const rows = (group: (typeof groups)[number]) => (
    <ul className="m-0 flex list-none flex-col gap-1 p-0">
      {group.models.map((m) => (
        <ModelRow
          key={m.name}
          model={m}
          marked={marked.includes(m.name)}
          agents={agents.includes(m.name)}
          toggle={() => setCandidates(toggled(marked, m.name, order))}
        />
      ))}
    </ul>
  );
  return (
    <>
      <Button size="small" variant="link" onClick={() => setCandidates(written?.candidates ?? [])}>
        {item.status === "open" ? t("choice.open") : t("planEdit.fix")}
      </Button>
      <Dialog
        open={candidates !== null}
        onOpenChange={(open) => !open && setCandidates(null)}
        title={t("choice.title")}
        wide
        footer={
          <>
            <span className="mr-auto self-center text-small text-muted-foreground">
              {t(`choice.marked.${modelsWay(marked)}`, {
                model: marked[0] ?? "",
                count: marked.length,
                candidates: marked.join(t("text.list")),
              })}
            </span>
            <Button
              variant="primary"
              disabled={busy || !canDecide(written, item.status, marked, started)}
              onClick={decide}
            >
              {t("choice.decide")}
            </Button>
            <Button onClick={() => setCandidates(null)}>{t("common.cancel")}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 px-5 py-4">
          <p className="m-0 text-small text-muted-foreground">
            {t("choice.howTo", { max: MAX_CANDIDATES })}
          </p>
          {groups.map((group) =>
            FOLDED.includes(group.as) ? (
              <details
                key={group.as}
                // Open when a model in it is marked: what is chosen is never hidden.
                open={group.models.some((m) => marked.includes(m.name))}
                className="flex flex-col gap-1.5"
              >
                <summary className="cursor-pointer text-body font-semibold">
                  {t("choice.folded", {
                    group: t(`choice.group.${group.as}`),
                    count: group.models.length,
                  })}
                </summary>
                <p className="m-0 my-1.5 text-small text-muted-foreground">
                  {t(`choice.groupHelp.${group.as}`)}
                </p>
                {rows(group)}
              </details>
            ) : (
              <section key={group.as} className="flex flex-col gap-1.5">
                <h4 className="m-0 text-body font-semibold">{t(`choice.group.${group.as}`)}</h4>
                <p className="m-0 text-small text-muted-foreground">
                  {t(`choice.groupHelp.${group.as}`)}
                </p>
                {rows(group)}
              </section>
            ),
          )}
        </div>
      </Dialog>
    </>
  );
}
