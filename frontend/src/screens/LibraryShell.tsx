// The library with its reception on the left (annotation's screens/LibraryShell.tsx): the list of
// datasets is the reception's usual screen, and the talk with it is every worker's talk (Talk)
// at the library's place. What is the library's here is how its right follows the talk: a place
// the reception opens, and a request handed to an experiment's steward moving the left and the
// right there. The steward is an experiment's: choosing it opens the experiment opened last;
// before any was opened it cannot be chosen.
import type { ReactNode } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { AgentEvent, AgentKey, Experiment } from "@/api/types";
import { t } from "@/i18n";
import type { LookingAt } from "@/lib/talk";
import { homeOf, workerAt } from "@/lib/home";
import { calledName } from "@/lib/library";
import { formatRoute, go, type LibraryRoute, TABS } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { enterToTalk, readOnRight, useLastExperiment, useSideLayout } from "@/lib/viewState";
import { PageHeader } from "@/components/PageHeader";
import { LocationBar, stageStyle } from "./LocationBar";
import { AgentShell } from "./AgentShell";
import { Settings } from "./Settings";
import { Talk, type TalkRight } from "./Talk";
import { WorkerTabs } from "./WorkerTabs";

/** Into an experiment, to talk with its worker: a request handed to it, "talk there", or a place
 * opened. */
function toExperimentWorker(experimentId: string) {
  enterToTalk(experimentId);
  go(homeOf(workerAt("experiment"), experimentId));
}

/** A place the reception opens: an experiment, at a tab. */
function openPlace(place: Record<string, unknown>) {
  const experimentId = String(place.experiment_id);
  enterToTalk(experimentId);
  const tab = TABS.find((each) => each === place.tab) ?? null;
  go({ screen: "experiment", experimentId, tab });
}

/** The library's right follows its talk: the newest line that goes somewhere (a request handed
 * to an experiment's steward, a place the person asked to open now). */
const right: TalkRight = {
  follow: (lines: AgentEvent[]) => {
    for (const line of [...lines].reverse()) {
      const handedTo = line.data?.experiment_id;
      if (line.kind === "note" && line.data?.note === "handed" && typeof handedTo === "string") {
        toExperimentWorker(handedTo);
        return;
      }
      if (line.kind === "open" && line.data?.now) {
        openPlace(line.data);
        return;
      }
    }
  },
  boxOnRight: () => false,
  shownOnRight: () => false,
  open: openPlace,
  go: toExperimentWorker,
};

function LibraryLinks({ route }: { route: LibraryRoute }) {
  const active = route.papers
    ? "papers"
    : route.section === "shelf"
      ? "models"
      : (route.section ?? "data");
  return (
    <nav aria-label={t("library.title")} className="flex max-w-full flex-wrap items-center gap-1">
      {(["data", "experiments", "models", "papers"] as const).map((section) => (
        <button
          key={section}
          type="button"
          data-library={section}
          aria-current={active === section ? "page" : undefined}
          className={stageStyle}
          onClick={() => {
            readOnRight();
            go({
              screen: "library",
              ...(section === "papers" ? { papers: {} } : section === "data" ? {} : { section }),
            });
          }}
        >
          {section === "papers" ? t("object.paper") : t(`library.nav.${section}`)}
        </button>
      ))}
    </nav>
  );
}

export function LibraryShell({
  children,
  route,
  settings,
  showing,
}: {
  children: ReactNode;
  route: LibraryRoute;
  settings: boolean;
  showing?: LookingAt["showing"];
}) {
  const { papers, section } = route;
  const scope = settings
    ? t("settings.title")
    : papers
      ? t("object.paper")
      : section
        ? t(`library.nav.${section}`)
        : t("library.nav.data");
  // The library's worker is the left here; an experiment's is the one opened last's.
  const here = workerAt("library");
  const [last] = useLastExperiment();
  const experiment = useApi<Experiment>(last ? `/v1/experiments/${last}` : null);
  const there = last && experiment.data ? last : null;
  const [layout, setLayout] = useSideLayout();
  const choose = (agent: AgentKey) => {
    if (agent === here) {
      if (layout.folded) setLayout({ folded: false });
      return;
    }
    if (!there) return;
    enterToTalk(there);
    go(homeOf(agent, there));
  };
  const side = (
    <aside
      aria-label={t("side.panel")}
      className="flex min-h-0 min-w-0 flex-col bg-sheet max-[999px]:max-h-[70vh] min-[1000px]:h-full"
    >
      <WorkerTabs
        current={here}
        experimentId={there}
        folded={layout.folded}
        right={layout.right}
        onChoose={choose}
        onUnfold={() => setLayout({ folded: false })}
        unavailable={(agent) => (agent !== here && !there ? t("lib.noExperiment") : null)}
        note={(agent) =>
          agent === here
            ? t("lib.reception.short")
            : experiment.data
              ? t("lib.workersOf", { name: calledName(experiment.data) })
              : null
        }
      />
      {!layout.folded && (
        <Talk
          place={null}
          agent={here}
          scope={scope}
          looking={
            papers
              ? { showing: { type: "paper", where: papers, title: t("object.paper") } }
              : showing
                ? { showing }
                : undefined
          }
          right={{
            ...right,
            follow: (lines, asked) => {
              if (asked || (!settings && !papers && !section)) right.follow(lines, asked);
            },
            seeShown: (s) => {
              if (s.type === "experiment" && typeof s.where.model === "string")
                go({ screen: "library", section: "models", item: s.where.model });
              if (s.type === "shelf_model")
                go({ screen: "library", section: "shelf", item: s.id ?? undefined });
              if (s.type === "snapshot")
                go({
                  screen: "library",
                  section: "data",
                  item: s.id ?? undefined,
                  label: typeof s.where.label_id === "string" ? s.where.label_id : undefined,
                });
              if (s.type === "paper")
                go(
                  { screen: "library", papers: s.id ? { ...s.where, paper_id: s.id } : s.where },
                  "visit",
                );
            },
          }}
        />
      )}
    </aside>
  );
  const bar = <LocationBar library settings={settings} />;
  return (
    <AgentShell
      side={side}
      rightKey={
        settings ? "settings" : papers ? "papers" : formatRoute({ ...route, label: undefined })
      }
    >
      {settings ? (
        <Settings>{bar}</Settings>
      ) : (
        <div className="min-h-screen">
          <PageHeader
            stages={<LibraryLinks route={route} />}
            detail={
              section === "new" ? (
                t("library.nav.new")
              ) : (
                <Button
                  data-library="new"
                  className="pointer-coarse:min-h-[44px]"
                  variant="primary"
                  onClick={() => {
                    readOnRight();
                    go({
                      screen: "library",
                      section: "new",
                      item: section === "data" ? route.item : undefined,
                    });
                  }}
                >
                  <Plus className="size-4" aria-hidden />
                  {t(section === "data" && route.item ? "library.data.new" : "library.nav.new")}
                </Button>
              )
            }
          >
            {bar}
          </PageHeader>
          {children}
        </div>
      )}
    </AgentShell>
  );
}
