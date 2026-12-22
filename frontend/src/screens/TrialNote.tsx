// One trial's note (definition 10; annotation's loupe): opened from its card or its row, closed back
// to the tab it was opened from, with the trial before and after it. What decides is already on
// the card (annotation: the gallery decides, the loupe checks one thing); here is why: the card,
// the plan as it was when the trial was decided against the plan now, the steward's thoughts on
// it, its runs and where its metric is lost, and its figures (training, mistakes, model,
// program). While it is open, the steward's lines do not move the right; each keeps its link.
import type { ObjectSet, TrialPath } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { go, type Tab } from "@/lib/route";
import { planValueText } from "@/lib/talk";
import { useApi, type Loaded } from "@/lib/useApi";
import type { Preview } from "./ImageChanges";
import { ResultCharts } from "./ResultCharts";
import { FactView } from "./ResultViews";
import { TrialPathView } from "./TrialPathView";

type Values = Record<string, unknown>;

/** The plan as it was when the trial was decided, against the plan now: the items that differ. */
function PlanThen({ fact }: { fact: Values }) {
  const plan = fact.plan as
    | { id: number; changed: Record<string, { then: unknown; now: unknown }> }
    | undefined;
  if (!plan) return null;
  const changed = Object.entries(plan.changed);
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="m-0 text-heading">{t("note.plan")}</h3>
      {changed.length === 0 ? (
        <p className="m-0 text-small">{t("note.plan.same")}</p>
      ) : (
        <table className="w-full border-collapse text-small">
          <thead>
            <tr className="border-b border-line text-left text-muted-foreground">
              <th className="px-2.5 py-1.5">{t("note.plan.item")}</th>
              <th className="px-2.5 py-1.5">{t("note.plan.then")}</th>
              <th className="px-2.5 py-1.5">{t("note.plan.now")}</th>
            </tr>
          </thead>
          <tbody>
            {changed.map(([item, values]) => (
              <tr key={item} className="border-b border-line">
                <td className="px-2.5 py-1.5">{t(`plan.item.${item}`)}</td>
                <td className="px-2.5 py-1.5">{planValueText(item, values.then)}</td>
                <td className="px-2.5 py-1.5">{planValueText(item, values.now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function TrialNote({
  experimentId,
  trial,
  from,
  paths,
  preview,
}: {
  paths: Loaded<ObjectSet<TrialPath>>;
  preview: Preview;
  experimentId: string;
  trial: number;
  /** The tab it was opened from: closing goes back there. */
  from: Tab | null;
}) {
  const base = `/v1/experiments/${experimentId}/objects`;
  const facts = useApi<ObjectSet<Values>>(`${base}/trial_facts?trial=${trial}`);
  const numbers = (paths.data?.items ?? []).map((c) => c.trial);
  const at = numbers.indexOf(trial);
  const path = paths.data?.items.find((c) => c.trial === trial);
  const card = path?.card;
  const fact = facts.previous ? null : facts.data?.items[0];
  const open = (number: number) => go({ screen: "trial", experimentId, trial: number, from });
  return (
    <main className="flex flex-col gap-5 px-5 py-4">
      <nav className="flex flex-wrap items-center gap-2" aria-label={t("note.nav")}>
        <Button
          size="small"
          variant="link"
          disabled={at <= 0}
          onClick={() => open(numbers[at - 1])}
        >
          {at > 0 ? t("note.before", { trial: numbers[at - 1] }) : t("note.before.none")}
        </Button>
        <Button
          size="small"
          variant="link"
          disabled={at < 0 || at >= numbers.length - 1}
          onClick={() => open(numbers[at + 1])}
        >
          {at >= 0 && at < numbers.length - 1
            ? t("note.after", { trial: numbers[at + 1] })
            : t("note.after.none")}
        </Button>
      </nav>
      {paths.error && <p className="m-0 text-failed">{errorText(paths.error)}</p>}
      {paths.data && !card && (
        <p className="m-0 text-muted-foreground">{t("note.noTrial", { trial })}</p>
      )}
      {path && <TrialPathView experimentId={experimentId} path={path} inNote preview={preview} />}
      {fact && <PlanThen fact={fact} />}
      <section className="flex flex-col gap-1.5">
        <h3 className="m-0 text-heading">{t("note.facts")}</h3>
        {facts.error && <p className="m-0 text-failed">{errorText(facts.error)}</p>}
        {fact && <FactView fact={fact} />}
      </section>
      {paths.data && path && (
        <ResultCharts experimentId={experimentId} paths={paths.data.items} trial={trial} inNote />
      )}
    </main>
  );
}
