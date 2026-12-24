import { Retry } from "@/components/Retry";
// The conversation belongs to the experiment. Switching evidence only replaces its right side.
import {
  detailPage,
  galleryWhere,
  resolveDesk,
  openTab,
  stageOf,
  type Report,
} from "@/lib/workspace";
import type { Plan, Experiment, ObjectSet, TrialPath, PlanState } from "@/api/types";
import { t } from "@/i18n";
import { selectedExample } from "@/lib/imageChanges";
import { learningWhere } from "@/lib/proposalReview";
import { errorText } from "@/lib/errorText";
import { PlanHistory, numberPlans, usePlanHistory } from "@/lib/planVersions";
import { SetScreenFocus } from "@/lib/screenFocus";
import { useEffect, useLayoutEffect, useState } from "react";
import { backTitle, bookmarkSelection, currentEntry, go, type Route } from "@/lib/route";
import { selectedSection } from "@/lib/address";
import { activeFlow } from "@/lib/experimentFlow";
import type { LookingAt } from "@/lib/talk";
import { useApi } from "@/lib/useApi";
import { readOnRight, useRememberExperiment } from "@/lib/viewState";
import { calledName } from "@/lib/library";
import { PageHeader } from "@/components/PageHeader";
import { LocationBar, StageLinks } from "./LocationBar";
import { AgentShell } from "./AgentShell";
import { AgentSide } from "./AgentSide";
import { Settings } from "./Settings";
import { ExperimentScreen } from "./ExperimentScreen";
import { ObjectHeading, ObjectsScreen, useObjectView } from "./ObjectsScreen";
import { useChangePreview } from "./ImageChanges";
import { TrialNote } from "./TrialNote";

type Place = Exclude<Route, { screen: "library" }>;

export function ExperimentPlace({ experimentId, route }: { experimentId: string; route: Place }) {
  const history = useApi<ObjectSet<Plan>>(`/v1/experiments/${experimentId}/objects/plan?all=true`);
  const plans = history.previous ? [] : (history.data?.items ?? []);
  return (
    <PlanHistory value={{ plans, version: numberPlans(plans) }}>
      <PlaceView key={experimentId} experimentId={experimentId} route={route} />
    </PlanHistory>
  );
}

function PlaceView({ experimentId, route }: { experimentId: string; route: Place }) {
  const { version } = usePlanHistory();
  useRememberExperiment(experimentId);
  const [focus, setFocus] = useState<LookingAt["focus"]>();
  const experiment = useApi<Experiment>(`/v1/experiments/${experimentId}`);
  const tab = route.screen === "experiment" ? (route.tab ?? "purpose") : null;
  const plan = useApi<PlanState>(
    tab === "purpose" ? `/v1/experiments/${experimentId}/plan/state` : null,
  );
  const primary =
    tab === "experiment" ||
    tab === "model" ||
    tab === "report" ||
    tab === "gallery" ||
    tab === "history";
  const reports = useApi<ObjectSet<Report>>(
    primary ? `/v1/experiments/${experimentId}/objects/report` : null,
  );
  const hasTrials = primary || tab === "results";
  const read = useApi<ObjectSet<TrialPath>>(
    hasTrials || route.screen === "trial"
      ? `/v1/experiments/${experimentId}/objects/trial_path`
      : null,
  );
  const paths = read.previous ? null : (read.data?.items ?? null);
  const view = useObjectView(route.screen === "objects" ? route : null);
  const desk =
    route.screen === "experiment"
      ? resolveDesk(
          { ...route, tab },
          paths ?? [],
          reports.previous ? [] : (reports.data?.items ?? []),
        )
      : null;
  // Normalize old shared links in place so the first action also has
  // the correct return target, even before a photo is loaded.
  const resolved = desk?.route;
  useEffect(() => {
    if (
      route.screen === "experiment" &&
      route.tab === "experiment" &&
      resolved &&
      (resolved.compare !== route.compare || resolved.against !== route.against)
    )
      go(resolved, "resolve");
  }, [route, resolved]);
  const trial = hasTrials ? desk?.trial : undefined;
  const selected = paths?.find((p) => p.trial === (route.screen === "trial" ? route.trial : trial));
  const preview = useChangePreview(
    experimentId,
    tab === "results" || route.screen === "trial" ? selected : undefined,
  );
  const current = selected?.trial;
  const visibleTrial = tab === "report" || tab === "gallery" ? undefined : current;
  const visibleReport =
    tab === "report" || (tab === "gallery" && !desk?.route.trial)
      ? desk?.report?.number
      : undefined;
  useLayoutEffect(() => {
    bookmarkSelection(route, visibleTrial, visibleReport);
  }, [route, visibleTrial, visibleReport]);
  let looking: LookingAt;
  let content;
  let heading;
  if (route.screen === "settings") {
    looking = {};
  } else if (route.screen === "objects") {
    looking = view.looking;
    heading = <ObjectHeading route={route} view={view} />;
    content = <ObjectsScreen key={route.type} route={route} view={view} />;
  } else if (route.screen === "trial") {
    looking = { tab: route.from ?? "results", trial: route.trial };
    heading = backTitle(route);
    content = (
      <TrialNote
        key={route.trial}
        experimentId={experimentId}
        trial={route.trial}
        from={route.from}
        paths={read}
        preview={preview}
      />
    );
  } else {
    looking = { tab: tab!, trial: current };
    const planId = plan.previous ? null : plan.data?.plan_id;
    if (tab === "purpose" && planId)
      looking.showing = {
        type: "plan",
        id: String(planId),
        where: {},
        title: t("versions.plan", { id: version(planId) }),
      };
    if (tab === "data") looking.showing = { type: "data_facts", where: {}, title: t("data.title") };
    if (current && tab === "model")
      looking.showing = {
        type: "figure",
        where: { name: "trial_structure", trial: current },
        title: t("figure.titleWith", {
          name: t("figure.trial_structure"),
          what: t("trial.number", { number: current }),
        }),
      };
    if (tab === "report" && desk?.report) {
      const number = desk.report.number;
      looking.showing = {
        type: "report",
        where: { number },
        title: t("desk.reportNo", { number }),
      };
    }
    if ((tab === "experiment" || tab === "gallery") && desk && current) {
      const { image, category, offset } = route;
      const section = selectedSection(route);
      const part = activeFlow(desk);
      const area =
        part === "input" || part === "learning"
          ? part
          : part === "model" && image
            ? "output"
            : section;
      const samples =
        part === "sample" && desk.path?.task !== "features" && (!desk.base || !!desk.base.measured);
      if (tab === "gallery" || samples || area === "output" || area === "evidence") {
        looking.showing = {
          type: "gallery",
          where: galleryWhere(
            desk,
            tab === "gallery" || samples
              ? {
                  view: "grid",
                  category: category ?? "all",
                  offset: offset ?? 0,
                  ...(route.order ? { order: route.order } : {}),
                }
              : area === "evidence"
                ? {
                    view: "evidence",
                    ...(route.group ? { group: route.group } : { bucket: route.bucket ?? 0 }),
                  }
                : image
                  ? {
                      image,
                      ...(route.group ? { group: route.group } : {}),
                      ...(route.points ? { points: route.points.join(",") } : {}),
                      ...(route.track != null ? { track: route.track } : {}),
                      ...(route.candidate ? { candidate: route.candidate } : {}),
                    }
                  : {},
          ),
          title: t(
            tab === "gallery" || samples
              ? "desk.images"
              : area === "evidence"
                ? "desk.distribution"
                : "desk.area.output",
          ),
        };
        looking.image = area === "evidence" || part === "sample" ? undefined : image;
      } else if (area === "structure" || area === "learning") {
        looking.showing = {
          type: "figure",
          where:
            area === "structure"
              ? { name: "trial_structure", trial: current }
              : learningWhere(
                  current,
                  undefined,
                  part === "learning" ? "val_select" : undefined,
                  part === "learning" && route.step != null
                    ? { trial: current, call: null, step: route.step }
                    : undefined,
                  route.seed,
                ),
          title:
            part === "learning" && route.step != null
              ? t("review.atStep", { trial: current, step: route.step })
              : t(`desk.area.${area}`),
        };
      } else if (area === "input") {
        looking.showing = { type: "data_facts", where: {}, title: t("data.title") };
      } else
        looking.showing = {
          type: "trial_path",
          where: { trial: current },
          title: t("trial.number", { number: current }),
        };
    }
    heading = backTitle({ ...route, trial: current ?? route.trial });
    if (tab === "purpose" || tab === "report") heading = looking.showing?.title ?? heading;
    if (tab === "gallery" && current)
      heading = desk?.against
        ? t("desk.pair", { a: desk.against, b: current })
        : t("trial.number", { number: current });
    if (tab === "history") heading = "";
    content = (
      <ExperimentScreen
        desk={desk!}
        ready={!primary || !!(paths && reports.data && !reports.previous)}
        reportError={reports.error ? errorText(reports.error) : undefined}
        experimentId={experimentId}
        paths={paths}
        preview={preview}
        tab={tab!}
        trial={trial}
        pathError={read.error ? errorText(read.error) : undefined}
      />
    );
  }
  if (tab === "history") {
    looking = { tab, showing: { type: "report", where: {}, title: t("tab.history") } };
  }
  if (current && (tab === "results" || route.screen === "trial")) {
    looking.showing = {
      type: "trial_path",
      where: { trial: current },
      title: t("trial.number", { number: current }),
    };
    const example = preview.full?.detail && selectedExample(preview.full);
    if (example) {
      looking.image = example.sha;
      looking.focus = { kind: "image", reference: example.sha, title: example.name };
    }
  }
  if (
    tab === "experiment" &&
    route.screen === "experiment" &&
    selectedSection(route) === "reason" &&
    current
  )
    looking.focus = { kind: "reason", reference: String(current), title: t("desk.area.reason") };
  if (focus) {
    looking = { ...looking, focus };
    if (focus.kind === "image") {
      looking.image = focus.reference;
      if (looking.showing?.type === "gallery")
        looking.showing = {
          ...looking.showing,
          where: { ...looking.showing.where, image: focus.reference },
        };
    }
  }
  const bar = (
    <LocationBar
      experimentId={experimentId}
      name={experiment.data ? calledName(experiment.data) : "…"}
      snapshotId={experiment.data?.snapshot_id}
    />
  );
  const stages = (
    <StageLinks
      stage={stageOf(route, looking.trial)}
      choose={(page) => {
        readOnRight();
        const entry = currentEntry();
        go(
          desk
            ? openTab(desk, page)
            : detailPage(experimentId, page, looking, entry?.overview, entry?.planOrigin),
          "stage",
        );
      }}
    />
  );
  return (
    <SetScreenFocus value={setFocus}>
      <AgentShell
        side={<AgentSide experimentId={experimentId} route={route} looking={looking} />}
        rightKey={
          route.screen === "experiment"
            ? [
                tab,
                selectedSection(route),
                desk?.route.compare,
                route.report,
                route.trial,
                route.against,
                route.offset,
              ].join(":")
            : route.screen === "objects"
              ? [route.type, route.id, route.where.module].join(":")
              : route.screen
        }
      >
        {route.screen === "settings" ? (
          <Settings stages={stages}>{bar}</Settings>
        ) : (
          <div className="flex min-h-screen min-w-0 flex-col">
            <PageHeader stages={stages} detail={heading}>
              {bar}
            </PageHeader>
            {experiment.error && (
              <p className="m-0 px-5 py-3 text-failed">
                {errorText(experiment.error)} <Retry />
              </p>
            )}
            {content}
          </div>
        )}
      </AgentShell>
    </SetScreenFocus>
  );
}
