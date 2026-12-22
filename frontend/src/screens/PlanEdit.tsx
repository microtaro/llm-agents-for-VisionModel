import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { CHANGEABLE, type Edit, type EditableItem, editOf, valueOfEdit } from "@/lib/planEdit";
import { correctPlan } from "@/lib/propose";
import { queryClient, useApi } from "@/lib/useApi";

interface Place {
  name: string;
  here?: string;
  gpu: boolean;
}

const field = "rounded-md border border-line bg-surface px-2 py-1";

function Fields({ edit, set }: { edit: Edit; set: (edit: Edit) => void }) {
  const places = useApi<{ items: Place[] }>(edit.item === "machine" ? "/v1/machines" : null);
  switch (edit.item) {
    case "budget":
      return (
        <div className="flex flex-col gap-2">
          {(["runs", "hours"] as const).map((key) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-small">{t(`planEdit.budget.${key}`)}</span>
              <input
                type="number"
                min={key === "runs" ? 1 : 0.1}
                step={key === "runs" ? 1 : 0.5}
                value={edit[key]}
                disabled={edit.none}
                onChange={(e) => set({ ...edit, [key]: e.target.value })}
                className={`${field} w-40 disabled:opacity-60`}
              />
            </label>
          ))}
          <p className="m-0 text-xs text-muted-foreground">{t("planEdit.budget.help")}</p>
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={edit.none}
              onChange={(e) => set({ ...edit, none: e.target.checked })}
              className="accent-primary"
            />
            {t("planEdit.budget.none")}
          </label>
        </div>
      );
    case "target":
      return (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-small">{t(`planEdit.${edit.item}.label`)}</span>
            <input
              type="number"
              min={0.01}
              max={1}
              step={0.01}
              value={edit.text}
              disabled={edit.none}
              onChange={(e) => set({ ...edit, text: e.target.value })}
              className={`${field} w-40 disabled:opacity-60`}
            />
          </label>
          <label className="flex items-center gap-2 text-body">
            <input
              type="checkbox"
              checked={edit.none}
              onChange={(e) => set({ ...edit, none: e.target.checked })}
              className="accent-primary"
            />
            {t(`planEdit.${edit.item}.none`)}
          </label>
        </div>
      );
    case "limits":
      return (
        <div className="flex flex-col gap-2">
          {(["latency", "memory"] as const).map((key) => (
            <label key={key} className="flex flex-col gap-1">
              <span className="text-small">{t(`planEdit.limits.${key}`)}</span>
              <input
                type="number"
                min={0}
                // Any value over 0 (66.7 ms): the step would mark it wrong.
                step="any"
                value={edit[key]}
                onChange={(e) => set({ ...edit, [key]: e.target.value })}
                className={`${field} w-40`}
              />
            </label>
          ))}
          <p className="m-0 text-small text-muted-foreground">{t("planEdit.limits.help")}</p>
        </div>
      );
    case "scope":
      return (
        <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0">
          {(["consult", "delegated"] as const).map((way) => (
            <label key={way} className="flex items-baseline gap-2 text-body">
              <input
                type="radio"
                name="plan-scope"
                checked={edit.way === way}
                onChange={() => set({ ...edit, way })}
                className="accent-primary"
              />
              <span>
                {t(`planEdit.scope.${way}`)}
                <span className="block text-small text-muted-foreground">
                  {t(`planEdit.scope.${way}Help`)}
                </span>
              </span>
            </label>
          ))}
          <label className="my-1 flex flex-wrap items-center gap-2">
            {t("desk.reportWhen")}
            <select
              className="rounded border border-line bg-sheet px-2 py-1"
              value={edit.reporting ?? "auto"}
              onChange={(e) =>
                set({ ...edit, reporting: e.currentTarget.value as typeof edit.reporting })
              }
            >
              {(["auto", "trial", "stop"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`desk.mode.${k}`)}
                </option>
              ))}
            </select>
          </label>
          <small className="text-muted-foreground">{t("desk.noPause")}</small>
          {/* What may be changed belongs to delegating: shown only then. */}
          {edit.way === "delegated" && (
            <fieldset className="m-0 ml-6 flex flex-col gap-1 border-0 p-0">
              <legend className="mb-1 p-0 text-small">{t("planEdit.scope.changeable")}</legend>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-1.5">
                {CHANGEABLE.map((c) => (
                  <label
                    key={c}
                    className="flex cursor-pointer items-center gap-2 rounded border border-line p-2 text-small has-checked:border-action has-checked:bg-selected"
                  >
                    <input
                      type="checkbox"
                      checked={edit.chosen.includes(c)}
                      onChange={(e) =>
                        set({
                          ...edit,
                          chosen: e.target.checked
                            ? [...edit.chosen, c]
                            : edit.chosen.filter((x) => x !== c),
                        })
                      }
                      className="accent-primary"
                    />
                    {t(`plan.changeable.${c}`)}
                  </label>
                ))}
              </div>
              <p className="m-0 text-small text-muted-foreground">{t("planEdit.scope.checked")}</p>
            </fieldset>
          )}
        </fieldset>
      );
    case "machine":
      if (places.error) return <p className="m-0 text-failed">{errorText(places.error)}</p>;
      return (
        <fieldset className="m-0 flex flex-col gap-1 border-0 p-0">
          {(places.data?.items ?? []).map((place) => (
            <label key={place.name} className="flex items-center gap-2 text-body">
              <input
                type="radio"
                name="plan-machine"
                checked={edit.machine === place.name}
                onChange={() => set({ ...edit, machine: place.name })}
                className="accent-primary"
              />
              {place.name === "local"
                ? t("planEdit.machine.local", {
                    name: place.here ?? "",
                    device: t(place.gpu ? "planEdit.gpu" : "planEdit.cpu"),
                  })
                : t("planEdit.machine.named", {
                    name: place.name,
                    device: t(place.gpu ? "planEdit.gpu" : "planEdit.cpu"),
                  })}
            </label>
          ))}
        </fieldset>
      );
  }
}

/** The button by a plan row that opens its correction, and the window it opens. */
export function PlanEdit({
  experimentId,
  item,
  value,
}: {
  experimentId: string;
  item: EditableItem;
  value: unknown;
}) {
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const checked = edit ? valueOfEdit(edit) : null;
  const decide = () => {
    if (!checked || !("value" in checked)) return;
    setBusy(true);
    correctPlan(
      experimentId,
      { [item]: checked.value },
      t("planEdit.decision", { item: t(`plan.item.${item}`) }),
      t("going.reason"),
    )
      .then(() => {
        toast.success(t("planEdit.decided", { item: t(`plan.item.${item}`) }));
        setEdit(null);
        void queryClient.invalidateQueries();
      })
      .catch((reason: unknown) => toast.error(errorText(reason)))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <Button size="small" variant="link" onClick={() => setEdit(editOf(item, value))}>
        {t("planEdit.fix")}
      </Button>
      <Dialog
        open={edit !== null}
        onOpenChange={(open) => !open && setEdit(null)}
        title={t("planEdit.title", { item: t(`plan.item.${item}`) })}
        footer={
          <>
            <Button
              variant="primary"
              disabled={busy || !checked || !("value" in checked)}
              onClick={decide}
            >
              {t("planEdit.decide")}
            </Button>
            <Button onClick={() => setEdit(null)}>{t("common.cancel")}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 px-5 py-4">
          {edit && <Fields edit={edit} set={setEdit} />}
          {checked && "problem" in checked && (
            <p className="m-0 text-small text-failed">{t(checked.problem)}</p>
          )}
          <p className="m-0 text-small text-muted-foreground">{t("planEdit.note")}</p>
        </div>
      </Dialog>
    </>
  );
}
