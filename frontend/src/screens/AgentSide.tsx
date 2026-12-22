// The left inside an experiment (annotation's screens/AgentSide.tsx): the workers' buttons and the
// talk (Talk, every worker's alike) with the experiment's steward. The reception is the library's:
// choosing it goes back to the library. What is the experiment's here is how its right follows
// the talk: a set the steward showed opens on the right; the right never moves the left.
import { Button } from "@/components/ui/button";
import { useApi } from "@/lib/useApi";
import { atReport, page, type Report } from "@/lib/workspace";
import type { AgentKey, Proposal, Shown, ObjectSet } from "@/api/types";
import { t } from "@/i18n";
import { lookedOf, useTaskAxes } from "@/lib/figures";
import { homeOf, workerAt } from "@/lib/home";
import { followingShow, go, routeForShown, tabOfPlace, type Route } from "@/lib/route";
import { nextShow, evidenceVisible, shownOf } from "@/lib/shown";
import { type LookingAt, rightWords } from "@/lib/talk";
import { readOnRight, useSideLayout } from "@/lib/viewState";
import { Talk, type TalkRight } from "./Talk";
import { WorkerTabs } from "./WorkerTabs";

export function AgentSide({
  experimentId,
  route,
  looking,
}: {
  experimentId: string;
  route: Route;
  /** What the person looks at on the right, sent with the words. */
  looking: LookingAt;
}) {
  const agent = workerAt("experiment");
  const [layout, setLayout] = useSideLayout();
  const axes = useTaskAxes(experimentId);
  const timeline = useApi<ObjectSet<Report>>(`/v1/experiments/${experimentId}/objects/report`);
  const byAnswer = new Map(
    timeline.previous ? [] : timeline.data?.items.filter((r) => r.answer).map((r) => [r.answer, r]),
  );
  const onRight = (shown: Shown) => evidenceVisible(route, looking.showing, shown);
  const showSet = (shown: Shown, automatic = false) => {
    if (!automatic) readOnRight();
    if (!onRight(shown)) go(routeForShown(experimentId, shown), automatic ? "show" : "visit");
  };
  const right: TalkRight = {
    follow: (lines, asked) => {
      const shown = nextShow(lines, route, asked, followingShow());
      if (shown) showSet(shown, !asked);
    },
    seeShown: (shown) => showSet(shown),
    reportLinks: (line) => {
      const report = byAnswer.get(line.id);
      if (!report) return null;
      return (
        <div
          data-answer-report={report.number}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-1.5"
        >
          <Button
            variant="link"
            size="small"
            onClick={() => {
              readOnRight();
              go(atReport(experimentId, "report", report.number), "visit");
            }}
          >
            {t("depth.openReport", { n: report.number })} ↗
          </Button>
        </div>
      );
    },
    // Enter the specific trial the server has just started.
    decided: (box: Proposal) => {
      const tab = tabOfPlace(box.bot);
      if (tab && box.experiment_id)
        go(
          page(box.experiment_id, tab, {
            trial:
              box.tool === "trial_run" && typeof box.outcome?.number === "number"
                ? box.outcome.number
                : undefined,
          }),
          "visit",
        );
    },
    // Proposals are opened and answered in their original line.
    boxOnRight: () => false,
    // A figure the worker looked at is opened by the person, never followed.
    shownOnRight: (line) => {
      const shown = shownOf(line) ?? lookedOf(line, axes);
      return shown ? onRight(shown) : false;
    },
  };
  // Another worker is talked with at its place: the library's at the list.
  const choose = (next: AgentKey) => {
    if (layout.folded) setLayout({ folded: false });
    if (next !== agent) go(homeOf(next, experimentId));
  };

  return (
    <aside
      aria-label={t("side.panel")}
      className="flex min-h-0 min-w-0 flex-col bg-sheet max-[999px]:max-h-[70vh] min-[1000px]:h-full"
    >
      <WorkerTabs
        current={agent}
        experimentId={experimentId}
        folded={layout.folded}
        right={layout.right}
        onChoose={choose}
        onUnfold={() => setLayout({ folded: false })}
      />
      {!layout.folded && (
        <Talk
          place={experimentId}
          agent={agent}
          looking={looking}
          scope={route.screen === "settings" ? t("settings.title") : rightWords(looking)}
          right={right}
        />
      )}
    </aside>
  );
}
