import { ChevronRight } from "lucide-react";
import type { SnapshotCard } from "@/api/types";
import { t } from "@/i18n";
import { datasetName } from "@/lib/datasets";
import { formatRoute, go } from "@/lib/route";
import { readOnRight } from "@/lib/viewState";

export function DatasetHeading({ name, total }: { name: string; total?: number }) {
  return (
    <>
      <span
        className={`min-w-0 text-lead font-semibold text-action ${total == null ? "truncate" : "line-clamp-2 [overflow-wrap:anywhere]"}`}
      >
        {name}
      </span>
      {total != null && (
        <span className="ml-auto shrink-0 text-body font-semibold tabular-nums">
          {t("library.data.count", { count: total })}
        </span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-action" />
    </>
  );
}

/** A dataset may have several versions. Always open this experiment's own snapshot. */
export function ExperimentDatasetLink({
  snapshotId,
  snapshot,
}: {
  snapshotId: string;
  snapshot?: SnapshotCard;
}) {
  const target = { screen: "library", section: "data", item: snapshotId } as const;
  const data = snapshot?.id === snapshotId ? snapshot : undefined;
  const fixed = t("dataset.fixed", { id: snapshotId });
  const name = !data
    ? fixed
    : data.error
      ? t("snapshot.unreadable", { id: snapshotId })
      : datasetName(data);
  const label = [t("library.data.input"), name, data && !data.error && fixed]
    .filter(Boolean)
    .join(" · ");
  return (
    <a
      data-experiment-source={snapshotId}
      href={formatRoute(target)}
      title={label}
      aria-label={label}
      onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        readOnRight();
        go(target);
      }}
      className="inline-flex min-h-9 max-w-[min(36%,7.25rem)] shrink-0 items-center gap-0.5 rounded-md text-action hover:underline focus-visible:underline pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"
    >
      <DatasetHeading name={name} />
    </a>
  );
}
