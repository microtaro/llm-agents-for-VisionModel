// The experiment stays above whatever target is open, including a worker's
// figure. Each stage remains a link, including the one containing that figure.
import { BookOpen, ChevronRight } from "lucide-react";
import { useEffect } from "react";
import type { ObjectSet, SnapshotCard } from "@/api/types";
import { QuitButton } from "@/components/QuitButton";
import { SettingsButton } from "@/components/SettingsButton";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { openPapers } from "@/lib/papers";
import { formatRoute, go, PAGES, type Page } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { ExperimentDatasetLink } from "./DatasetLink";
import type { AppSettings } from "./Settings";
import { JobsButton } from "./WorkJobs";

const library = { screen: "library" } as const;

type ExperimentPlace = {
  experimentId: string;
  name: string;
  snapshotId?: string;
};

function ExperimentPath({ experimentId, name, snapshotId }: ExperimentPlace) {
  const snapshot = useApi<ObjectSet<SnapshotCard>>(
    `/v1/experiments/${experimentId}/objects/snapshot`,
    "saved",
  );
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 text-title @max-[42rem]/header:basis-full @max-[32rem]/header:text-body">
      <a
        href={formatRoute(library)}
        className="shrink-0 text-action underline underline-offset-2"
        onClick={(event) => {
          if (
            event.button !== 0 ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey ||
            event.altKey
          )
            return;
          event.preventDefault();
          go(library);
        }}
      >
        {t("library.title")}
      </a>
      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      {snapshotId && (
        <ExperimentDatasetLink
          snapshotId={snapshotId}
          snapshot={snapshot.previous ? undefined : snapshot.data?.items[0]}
        />
      )}
      <h1 className="m-0 min-w-0 truncate text-title @max-[32rem]/header:text-body" title={name}>
        {name}
      </h1>
    </div>
  );
}

export const stageStyle =
  "inline-flex min-h-9 cursor-pointer items-center justify-center rounded-md px-3 text-body font-medium whitespace-nowrap text-ink hover:bg-hover aria-[current=page]:bg-selected aria-[current=page]:font-semibold aria-[current=page]:text-selected-ink pointer-coarse:min-h-[44px] @max-[38rem]/header:px-2 @max-[30rem]/header:text-small";

export function StageLinks({ stage, choose }: { stage?: Page; choose: (page: Page) => void }) {
  return (
    <nav aria-label={t("tab.label")} className="flex max-w-full flex-wrap items-center gap-1">
      {PAGES.map((page) => (
        <button
          key={page}
          type="button"
          data-stage={page}
          aria-current={stage === page ? "page" : undefined}
          onClick={() => choose(page)}
          className={stageStyle}
        >
          {t(`tab.${page}`)}
        </button>
      ))}
    </nav>
  );
}

export function LocationBar(props: ExperimentPlace | { library: true; settings: boolean }) {
  const isLibrary = "library" in props;
  const label = t("object.paper");
  const { data } = useApi<AppSettings>("/v1/settings", "saved");
  const edition = data && t("app.version", { version: data.machine.version });
  useEffect(() => {
    if (!edition) return;
    const title = document.title;
    document.title = `${title} · ${edition}`;
    return () => {
      document.title = title;
    };
  }, [edition]);
  return (
    <>
      {!isLibrary ? (
        <ExperimentPath {...props} />
      ) : (
        <div className="flex min-h-[calc(2.25rem+1px)] min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 @max-[42rem]/header:basis-full">
          <h1 className="m-0 flex items-center gap-2 text-title">
            <img src="/icon.png" alt="" width="26" height="26" />
            {t("library.title")}
          </h1>
          {!props.settings && edition && (
            <span
              data-app-version=""
              className="rounded bg-table px-2 py-1 text-small font-medium text-ink"
            >
              {edition}
            </span>
          )}
        </div>
      )}
      <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-x-3.5 gap-y-1 @max-[62rem]/header:gap-x-1">
        {data?.machine.model_execution === false && (
          <span className="rounded bg-table px-2 py-1 text-small" title={t("app.reviewDetail")}>
            {t("app.review")}
          </span>
        )}
        {!isLibrary && (
          <Button
            variant="link"
            title={label}
            className="@max-[62rem]/header:size-8"
            onClick={() => openPapers(props.experimentId)}
          >
            <BookOpen className="size-4" aria-hidden />
            <span className="@max-[62rem]/header:sr-only">{label}</span>
          </Button>
        )}
        <JobsButton experimentId={isLibrary ? null : props.experimentId} />
        <SettingsButton />
        <ThemeToggle />
        <QuitButton />
      </div>
    </>
  );
}
