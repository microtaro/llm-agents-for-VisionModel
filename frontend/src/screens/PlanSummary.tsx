import { PlanEdit } from "./PlanEdit";
import type { PlanContent } from "@/api/types";
import { t } from "@/i18n";
import { scoreText } from "@/lib/experimentReading";
import { planValueText } from "@/lib/talk";
import { metricName } from "./TrialComparison";

/** The same landmarks on the current plan and on the immutable version cited
 * by a trial. A missing target and an explicitly open-ended target differ. */
export function PlanSummary({
  values,
  metric,
  experimentId,
}: {
  experimentId?: string;
  values: Partial<PlanContent>;
  metric?: string;
}) {
  const { goal, target, policy } = values;
  const models = policy?.candidates;
  const text = (key: keyof PlanContent) =>
    values[key] === undefined ? t("plan.status.open") : planValueText(key, values[key]);
  return (
    <div data-plan-summary="" className="@container min-w-0 [overflow-wrap:anywhere]">
      <h2 className="m-0 max-w-[58em] text-[1.15rem] font-semibold leading-relaxed">
        {goal || t("plan.status.open")}
      </h2>
      <dl className="mt-3 mb-0 grid grid-cols-2 gap-3 border-t border-line pt-3 text-body @min-[40rem]:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div>
          <dt className="text-small text-muted-foreground">{t("plan.item.policy")}</dt>
          <dd className="m-0 mt-1 font-semibold">
            {models?.length ? models.join(t("text.list")) : text("policy")}
          </dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">
            {metric ? metricName(metric) + " · " + t("depth.goalLabel") : t("plan.item.target")}
          </dt>
          <dd className="m-0 mt-1 font-semibold">
            {target === null
              ? t("plan.noTarget")
              : typeof target === "number" && metric
                ? scoreText(metric, target)
                : text("target")}
          </dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">
            {t("plan.item.budget")}{" "}
            {experimentId && values.budget !== undefined && (
              <PlanEdit experimentId={experimentId} item="budget" value={values.budget} />
            )}
          </dt>
          <dd className="m-0 mt-1 font-semibold">{text("budget")}</dd>
        </div>
        <div>
          <dt className="text-small text-muted-foreground">{t("plan.item.machine")}</dt>
          <dd className="m-0 mt-1 font-semibold">
            {values.machine && values.machine !== "local" ? values.machine : text("machine")}
          </dd>
        </div>
      </dl>
    </div>
  );
}
