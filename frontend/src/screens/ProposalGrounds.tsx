// What a worker's proposal stands on (definition 6): its kind, what it expects and what it looked
// at. Each thing looked at opens on the right as the worker saw it (a set of a type), so what the
// person checks is what the worker looked at. A box of the library has no experiment to open them
// in: they are named only.
import type { Proposal, Shown } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { figureTitle, useTaskAxes } from "@/lib/figures";
import { EXPECTED_SIGN } from "@/lib/map";
import { GitCompareArrows, Images, ChartColumn } from "lucide-react";
import { go, type Route } from "@/lib/route";
import { proposedPlanRows } from "@/lib/planVersions";
import { readOnRight } from "@/lib/viewState";

function inspect(route: Route) {
  readOnRight();
  go(route, "visit");
}

export function ProposalGrounds({ box }: { box: Proposal }) {
  if (!box.kind) return null;
  const experimentId = box.experiment_id;
  return (
    <div className="flex flex-col gap-1 text-xs">
      <span>
        <b>{t(`proposal.kind.${box.kind}`)}</b>
        {box.expected && (
          <b className="text-ink">
            {" "}
            {EXPECTED_SIGN[box.expected]} {t(`map.expected.${box.expected}`)}
          </b>
        )}
        {box.expectation && (
          <span className="text-muted-foreground">
            {" "}
            {t("proposal.expectation", { text: box.expectation })}
          </span>
        )}
      </span>
      <GroundLinks experimentId={experimentId} grounds={box.grounds ?? []} />
      {experimentId && <ArchiveLink experimentId={experimentId} proposal={box.id} />}
    </div>
  );
}

/** The same checked links in chat, at the decision and at the resulting trial. */
export function GroundLinks({
  experimentId,
  grounds,
}: {
  experimentId: string | null;
  grounds: Shown[];
}) {
  const axes = useTaskAxes(experimentId);
  if (!grounds.length) return null;
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className="text-muted-foreground">{t("proposal.grounds")}</span>
      {grounds.map((ground, index) => {
        const name =
          ground.type === "figure" && ground.where?.name
            ? figureTitle(ground.where, axes)
            : ground.title || t(`object.${ground.type}`);
        return experimentId ? (
          <Button
            key={index}
            variant="link"
            size="small"
            className="min-w-0 whitespace-normal text-left [overflow-wrap:anywhere] px-0"
            onClick={() =>
              inspect({
                screen: "objects",
                experimentId,
                type: ground.type,
                where: ground.where,
                id: ground.id,
                title: name,
              })
            }
          >
            {name}
          </Button>
        ) : (
          <span key={index}>{name}</span>
        );
      })}
    </span>
  );
}

export function ArchiveLink({
  experimentId,
  proposal,
}: {
  experimentId: string;
  proposal: string;
}) {
  return (
    <Button
      size="small"
      className="w-fit whitespace-normal text-left"
      variant="link"
      onClick={() =>
        inspect({
          screen: "objects",
          experimentId,
          type: "agent_call",
          where: { before_proposal: proposal },
          id: null,
          title: t("archive.link"),
        })
      }
    >
      {t("archive.link")}
    </Button>
  );
}

/** What can be inspected before replying in the conversation. */
export function ProposalViews({ box }: { box: Proposal }) {
  const experimentId = box.experiment_id;
  if (!experimentId) return null;
  const trial = box.args.trial;
  if ((box.tool === "trial_adopt" || box.tool === "trial_stop") && typeof trial === "number")
    return (
      <Button
        className="w-fit"
        size="small"
        onClick={() => inspect({ screen: "experiment", experimentId, tab: "results", trial })}
      >
        <ChartColumn aria-hidden className="size-4" />
        {t("edit.result", { trial })}
      </Button>
    );
  if (proposedPlanRows(box).length)
    return (
      <Button
        size="small"
        className="w-fit"
        onClick={() =>
          inspect({
            screen: "objects",
            experimentId,
            type: "proposal",
            where: {},
            id: box.id,
            title: t("versions.open"),
          })
        }
      >
        <GitCompareArrows className="size-4" aria-hidden />
        {t("versions.open")}
      </Button>
    );
  if (box.tool !== "trial_run") return null;
  const images = box.expected_images?.length ?? 0;
  const open = (name: string) =>
    inspect({
      screen: "objects",
      experimentId,
      type: "figure",
      where: { name, proposal: box.id },
      id: null,
      title: t(name === "trial_program" ? "edit.proposal" : "figure.trial_expected"),
    });
  return (
    <div className="flex min-w-0 flex-wrap gap-1" data-proposal-views="">
      <Button size="small" onClick={() => open("trial_program")}>
        <GitCompareArrows className="size-4" aria-hidden />
        {typeof box.args.thought === "number"
          ? t("edit.hypothesis", { number: box.args.thought })
          : t("edit.view")}
      </Button>
      {images > 0 && (
        <Button size="small" onClick={() => open("trial_expected")}>
          <Images className="size-4" aria-hidden />
          {t("edit.images", { count: images })}
        </Button>
      )}
    </div>
  );
}
