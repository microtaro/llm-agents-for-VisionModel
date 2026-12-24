import { usePlanHistory } from "@/lib/planVersions";
import { useRef, useLayoutEffect, type ReactNode } from "react";
import { frameCounts } from "@/lib/framePlot";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, Minus, Plus } from "lucide-react";
import type { Plan } from "@/api/types";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import type { FlowPart, Section } from "@/lib/address";
import { errorText } from "@/lib/errorText";
import { accountFor, citedPhoto, photoReading, scoreText } from "@/lib/experimentReading";
import { activeFlow, flowSelection, flowResults, flowPhoto } from "@/lib/experimentFlow";
import { go } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import {
  experimentPage,
  followTrial,
  galleryPage,
  isBoxes,
  page,
  useGallery,
  type Desk,
} from "@/lib/workspace";
import { FlowLearning } from "./FlowLearning";
import { flowMetric, FlowResults } from "./FlowResults";
import { FrameImage } from "./FrameImage";
import { useTrialTrace } from "./TrialLearning";
import { ImageCounts, muted, panel, ReadMessage, SeedPicker } from "./WorkSelection";
import "./experimentFlow.css";

export function MethodOverview({
  desk: d,
  counts,
}: {
  desk: Desk;
  counts?: Record<string, number>;
}) {
  const { version } = usePlanHistory();
  const path = d.path!,
    { route, base } = d,
    id = route.experimentId,
    part = activeFlow(d);
  const { card, trial, measured: run, task } = path;
  const plan = useApi<Plan>(`/v1/experiments/${id}/objects/plan/${path.plan_id}`, "saved");
  const agreed = plan.previous ? undefined : plan.data?.content;
  const match =
    route.seed == null ||
    (route.seed === run?.seed && (!base || route.seed === base.measured?.seed));
  const report = match ? accountFor(d) : undefined;
  const reading = report?.reading;
  const progress = useApi<import("@/api/types").ObjectSet<import("@/api/types").ExperimentNow>>(
    !run ? `/v1/experiments/${id}/objects/experiment_now` : null,
  );
  const ongoing = progress.previous
    ? []
    : (progress.data?.items[0]?.runs.filter((r) => r.trial === trial) ?? []);
  const method = (area: string) => reading?.method.find((m) => m.area === area);
  const header =
    reading?.question || path.before?.candidate?.aim || path.proposal?.title || card.aim;
  const { read, source, figure } = useTrialTrace(d, !!run);
  const split = source?.images;
  const used = split?.used,
    size = split?.val_select ?? counts?.val_select;
  const untrained = run?.untrained === true;
  const result = flowResults(d);
  const { counts: actual, before: priorCounts, base: compared } = result;
  const images = !!run && task !== "features" && (!base || !!compared);
  const index = useGallery(d, images ? {} : null);
  const gallery = index.data;
  const row = gallery && flowPhoto(d, gallery);
  const detail = useGallery(d, row ? { image: row.sha } : null);
  const data = detail.data;
  const output = data?.frames.find((f) => f.kind === "after");
  const src = row ? `/v1/experiments/${id}/images/${row.sha}?width=480` : "";
  const note = row && photoReading(d, row.sha);
  const trialName = (n: number) => t("trial.number", { number: n });
  const visit = (area: Section, image?: string) => go(experimentPage(d, area, image), "visit");
  const link = (area: Section, label?: string) => (
    <Button
      data-area={area}
      variant="link"
      onClick={() => visit(area, area === "output" ? row?.sha : undefined)}
    >
      {t(label ?? `desk.area.${area}`)}
      <ArrowUpRight className="size-4" aria-hidden />
    </Button>
  );
  const opening = useRef(false);
  const detailPanel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (opening.current && detailPanel.current) {
      detailPanel.current.scrollIntoView({ block: "nearest" });
    }
    opening.current = false;
  }, [part]);
  const toggle = (key: FlowPart) => {
    opening.current = key !== part;
    const last =
      figure?.observation?.series === "val_select" ? source?.points.at(-1)?.[0] : undefined;
    go(flowSelection(d, key, row?.sha, last), "select");
  };
  const metric = flowMetric(task, path.metric);
  const taskName = t(task === "segmentation" || task === "ocr" ? `flow.${task}` : `task.${task}`);
  const changeTitle = base ? t("flow.changed", { n: base.trial }) : t("flow.first", { n: trial });
  const label = (key: FlowPart) => (key === "change" ? changeTitle : t(`flow.${key}`));
  const node = (key: FlowPart, title: string, small?: string, thumb?: ReactNode) => {
    const open = part === key;
    const Icon = open ? Minus : Plus;
    return (
      <button
        type="button"
        data-flow-node={key}
        aria-expanded={open}
        aria-controls={open ? "flow-detail" : undefined}
        onClick={() => toggle(key)}
        className="relative flex min-w-0 cursor-pointer flex-col justify-center gap-1 rounded-lg border border-line px-3 py-2.5 text-left hover:border-action aria-expanded:border-action aria-expanded:ring-1 aria-expanded:ring-action"
      >
        <span className={"flex w-full items-center justify-between gap-1 " + muted}>
          {label(key)}
          <Icon className="size-4 shrink-0 text-action" aria-hidden />
        </span>
        <span className="flex w-full items-center justify-between gap-1.5">
          <span className="flex min-w-0 flex-col gap-1">
            <b className="line-clamp-3 text-heading leading-snug">{title}</b>
            {small && <span className={"line-clamp-2 leading-snug " + muted}>{small}</span>}
          </span>
          {thumb && <span className="flow-thumb">{thumb}</span>}
        </span>
      </button>
    );
  };
  const arrow = <ArrowRight data-flow-arrow="" aria-hidden />;
  const settings =
    base?.model && path.model && base.model !== path.model
      ? base.model + " → " + path.model
      : path.proposal?.title || card.aim;
  const steps =
    route.seed == null || route.seed === run?.seed ? run?.steps : source?.points.at(-1)?.[0];
  const training = steps != null ? t("desk.steps", { n: steps }) : t("desk.nMissing");
  const seed = source?.seed ?? (!read.previous && route.seed == null ? run?.seed : undefined);
  const before = priorCounts
    ? t("flow.prevErrors", { a: priorCounts.missed, b: priorCounts.extra })
    : compared?.card.mean != null
      ? metric + " " + scoreText(path.metric, compared.card.mean)
      : undefined;
  const assessment = actual ? t("flow.check", { n: actual.found + actual.missed }) : metric;
  const assessmentNote =
    actual && run?.count_score != null
      ? t("flow.cut", { n: run.count_score })
      : run?.predictions &&
          (route.seed == null || route.seed === run.seed || run.same_output_summary)
        ? t("depth.nClasses", { n: run.predictions.classes })
        : undefined;
  const fullPhoto = () => {
    if (!images) return null;
    if (!gallery || gallery.missing)
      return <ReadMessage desk={d} data={gallery} error={index.error} />;
    if (!row) return <span className={muted}>{t("desk.sampleError")}</span>;
    if (!data || data.missing) return <ReadMessage desk={d} data={data} error={detail.error} />;
    const frames = data.frames.filter((f) => f.kind === "before" || f.kind === "after");
    const errors = frameCounts(frames);
    if (!frames.length) return <span className={muted}>{t("desk.nMissing")}</span>;
    return (
      <>
        <div className="grid auto-cols-fr grid-flow-col gap-2" data-flow-frames={row.sha}>
          {[null, ...frames].map((f, i) => {
            const name = f ? trialName(f.kind === "before" ? base!.trial : trial) : t("desk.input");
            return (
              <button
                className="flex min-w-0 cursor-pointer flex-col gap-1 text-left text-small"
                key={name}
                onClick={() => visit("output", row.sha)}
              >
                <span className="flex min-h-0 w-full justify-center overflow-hidden rounded-md bg-backdrop aspect-[4/3] max-h-48">
                  {!f ? (
                    <img src={src} alt={row.name} className="size-full object-contain" />
                  ) : (
                    <FrameImage src={src} label={name} result={f.result} zoom={false} />
                  )}
                </span>
                <b>{name}</b>
                <span>
                  {f
                    ? errors
                      ? t("flow.prevErrors", { a: errors.missed[i - 1], b: errors.wrong[i - 1] })
                      : f.result.predicted || t("desk.errorCount", { n: f.result.errors })
                    : frames[0].result.actual || row.name}
                </span>
              </button>
            );
          })}
        </div>
        {note?.example ? (
          <span>{note.text}</span>
        ) : (
          note &&
          row.sha === citedPhoto(d) &&
          method("output")?.detail && <span>{method("output")!.detail}</span>
        )}
        <div className="flex flex-wrap items-center gap-x-4">
          <SeedPicker desk={d} data={data} />
          {link("output", "flow.full")}
        </div>
      </>
    );
  };
  const contents = () => {
    switch (part) {
      case "input":
        return (
          <>
            {used != null && split && (
              <div>
                <div className="mb-2 flex flex-wrap justify-between gap-2">
                  <b>{t("flow.used", { n: used })}</b>
                  <span>{t("flow.reserved", { n: split.holdout })}</span>
                </div>
                <div className="flex h-3 overflow-hidden rounded-full bg-line" aria-hidden>
                  <span className="bg-action" style={{ flex: used }} />
                  <span style={{ flex: split.holdout }} />
                </div>
              </div>
            )}
            {method("input")?.detail}
            {link("input", "flow.dataset")}
          </>
        );
      case "change":
        return (
          <>
            <div>
              <b>{t("flow.applied", { n: trial })}</b>　{card.aim}
            </div>
            {path.before?.candidate?.change && path.before.candidate.change !== card.aim && (
              <div>
                <b>{t("synthesis.change")}</b>　{path.before.candidate.change}
              </div>
            )}
            {path.before?.hypothesis && !path.before.candidate && (
              <div>
                <b>{t("synthesis.aim")}</b>　{path.before.hypothesis}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-x-4">
              {link("reason")}
              <Button
                variant="link"
                data-flow-code=""
                onClick={() =>
                  go(
                    {
                      screen: "objects",
                      experimentId: id,
                      type: "figure",
                      where: { name: "trial_program", trial },
                      id: null,
                      title: "",
                    },
                    "visit",
                  )
                }
              >
                {t(base ? "figure.trial_program" : "edit.full")}
                <ArrowUpRight aria-hidden className="size-4" />
              </Button>
            </div>
          </>
        );
      case "learning":
        return (
          <>
            {read.error ? (
              <span role="alert" className="text-failed">
                {errorText(read.error)}
              </span>
            ) : figure?.missing ? (
              <span>{t(`missing.${figure.missing}`)}</span>
            ) : source && figure?.observation.series === "val_select" ? (
              <FlowLearning
                desk={d}
                trace={source}
                loss={figure.observation.available.includes("loss")}
              />
            ) : (
              <span>{t(read.loading ? "desk.loading" : "flow.noReading")}</span>
            )}
            {method("learning")?.detail && <span>{method("learning")!.detail}</span>}
            {(!source?.points.length || figure?.observation.series !== "val_select") &&
              link("learning")}
          </>
        );
      case "sample":
        return (
          <>
            {images &&
              (!gallery || gallery.missing ? (
                <ReadMessage desk={d} data={gallery} error={index.error} />
              ) : (
                <>
                  {compared && (
                    <>
                      <b>{t("flow.sameData", { a: compared.trial, b: trial })}</b>
                      <ImageCounts desk={d} data={gallery} />
                    </>
                  )}
                  <div
                    className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-1.5"
                    data-flow-samples=""
                  >
                    {gallery.images.slice(0, 30).map((r) => (
                      <button
                        type="button"
                        className="aspect-square cursor-pointer overflow-hidden rounded border border-line hover:border-action"
                        key={r.sha}
                        onClick={() => visit("output", r.sha)}
                      >
                        <img
                          loading="lazy"
                          className="size-full object-contain"
                          src={`/v1/experiments/${id}/images/${r.sha}?width=120`}
                          alt={r.name}
                        />
                      </button>
                    ))}
                  </div>
                  <Button variant="link" onClick={() => go(galleryPage(d), "visit")}>
                    {t("desk.galleryOpen")}
                    <ArrowUpRight className="size-4" />
                  </Button>
                </>
              ))}
            {(!images || untrained) && link("input", "flow.dataset")}
          </>
        );
      case "model":
        return (
          <>
            <div className="flex w-full flex-wrap items-center justify-between gap-x-3">
              <b>{path.model ?? taskName}</b>
              {link("structure")}
            </div>
            {method("structure")?.detail}
            {fullPhoto()}
          </>
        );
      case "score":
        return (
          <>
            <span>
              <b>{metric}</b>　
              {agreed?.target != null
                ? t("desk.target", { target: scoreText(path.metric, agreed.target) })
                : null}
            </span>
            {actual && run?.count_score != null && (
              <span>{t("path.countHelp", { score: run.count_score })}</span>
            )}
            {reading?.finding && <span>{reading.finding}</span>}
            {reading?.limit && <span>{reading.limit}</span>}
            <div className="flex flex-wrap gap-x-4">
              {images && isBoxes(path) && link("evidence")}
              {images && link("output")}
              <Button
                variant="link"
                onClick={() =>
                  go({ screen: "trial", experimentId: id, trial, from: "experiment" }, "visit")
                }
              >
                {t("desk.notes")} ↗
              </Button>
            </div>
          </>
        );
    }
  };
  return (
    <div data-section="overview" className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
      <div className="flex flex-col gap-1" data-outcome="">
        {plan.error && (
          <p role="alert" className="text-failed">
            {errorText(plan.error)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-2 text-body" data-parent={base?.trial}>
          {base && (
            <>
              <Button variant="link" onClick={() => go(followTrial(d, base.trial), "visit")}>
                {t("flow.before", { n: base.trial })}
              </Button>
              {before && <span className={muted}>{before}</span>}
              <ArrowRight className="size-4 text-muted-foreground" aria-hidden />
            </>
          )}
          <b>{trialName(trial)}</b>
          <Button
            variant="link"
            className="ml-auto"
            onClick={() =>
              go(
                {
                  screen: "objects",
                  experimentId: id,
                  type: "plan",
                  id: String(path.plan_id),
                  where: {},
                  title: t("versions.plan", { id: version(path.plan_id) }),
                },
                "visit",
              )
            }
          >
            {t("versions.plan", { id: version(path.plan_id) })}
            <ArrowUpRight className="size-4" />
          </Button>
        </div>
        {report && reading && (
          <Button
            variant="link"
            onClick={() =>
              go(
                { screen: "experiment", experimentId: id, tab: "report", report: report.number },
                "visit",
              )
            }
          >
            {t("flow.reportSource", { n: report.number })}
          </Button>
        )}
        {header && <h2 className="m-0 text-[1.28rem] leading-snug">{header}</h2>}
        {agreed?.goal && agreed.goal !== header && (
          <details className={muted}>
            <summary className="w-fit cursor-pointer text-action">{t("flow.plan")}</summary>
            {agreed.goal}
          </details>
        )}
      </div>
      <section className={panel + " flow-sheet"}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
          <h3 className="m-0 text-heading">
            {t(!run ? "flow.unfinished" : untrained ? "flow.inference" : "flow.method")}
          </h3>
          {run && <span className={muted}>{t("flow.hint")}</span>}
        </div>
        {!run ? (
          <div className="flex flex-col items-start gap-2">
            <b>
              {ongoing.length
                ? t("now.server", {
                    running: ongoing.filter((r) => r.state === "running").length,
                    queued: ongoing.filter((r) => r.state === "queued").length,
                  })
                : t(`map.outcome.${card.outcome}`)}
            </b>
            {header !== card.aim && <span>{card.aim}</span>}
            <span className={muted}>
              {t("synthesis.scored", { total: card.runs, scored: card.scored })}
            </span>
            <div className="flex flex-wrap gap-4">
              {link("reason")}
              {link("input")}
              <Button variant="link" onClick={() => go(page(id, "results", { trial }), "visit")}>
                {t("desk.records")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flow-map" data-method="" data-untrained={untrained}>
            {!untrained && (
              <>
                {node(
                  "input",
                  used != null
                    ? t("common.images", { count: used })
                    : t(read.loading ? "desk.loading" : "desk.unknown"),
                  method("input")?.title ??
                    (split ? t("flow.reserved", { n: split.holdout }) : undefined),
                )}
                {arrow}
                {node(
                  "learning",
                  training,
                  method("learning")?.title ??
                    (seed != null ? t("learn.seed", { seed }) : undefined),
                )}
                <ArrowLeft data-flow-arrow="" aria-hidden />
              </>
            )}
            {node(
              "change",
              settings === header
                ? (method("learning")?.title ?? path.model ?? t("desk.change"))
                : settings,
              untrained ? t("desk.untrained") : undefined,
            )}
            <div className="flow-weight">
              <ArrowDown aria-hidden />
              {t(untrained ? "flow.trained" : "flow.weight")}
            </div>
            {node(
              "sample",
              size != null ? t("common.images", { count: size }) : t("desk.unknown"),
              task === "classification" && output?.result.actual
                ? t("flow.photoTruth", { value: output.result.actual })
                : undefined,
              row && <img className="size-full object-contain" alt={row.name} src={src} />,
            )}
            {arrow}
            {node(
              "model",
              task === "classification" && output?.result.predicted
                ? t("flow.photoGuess", { value: output.result.predicted })
                : taskName,
              path.model ?? undefined,
              output && isBoxes(path) && (
                <FrameImage src={src} result={output.result} zoom={false} label={taskName} />
              ),
            )}
            {arrow}
            {node("score", assessment, assessmentNote)}
          </div>
        )}
        {part && run && (
          <div
            ref={detailPanel}
            id="flow-detail"
            data-flow-detail={part}
            className="mt-3 scroll-mb-6 flex min-w-0 flex-col items-stretch gap-2 border-t border-line pt-2 text-body leading-relaxed"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <b className="text-action">{label(part)}</b>
              <Button variant="link" onClick={() => toggle(part)}>
                {t("flow.close")}
                <Minus className="size-4" />
              </Button>
            </div>
            {contents()}
          </div>
        )}
      </section>
      {(run || card.mean != null) && <FlowResults desk={d} count={size} result={result} />}
    </div>
  );
}
