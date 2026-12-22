import { TriangleAlert } from "lucide-react";
import type { Thought } from "@/api/types";
import { t } from "@/i18n";

export function Assessment({ thought, compact = false }: { thought: Thought; compact?: boolean }) {
  const issue = thought.assessment_issue;
  const state = t(`thought.${compact ? "short" : "state"}.${thought.state}`);
  if (!issue) return <>{state}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-assessment-issue={issue}>
      <span className="text-muted-foreground">{state}</span>
      <span
        className={`inline-flex items-center gap-1 font-semibold ${issue === "checks_not_met" ? "text-failed" : "text-processing-ink"}`}
      >
        <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
        {t(`thought.issue.${issue}`)}
      </span>
    </span>
  );
}
