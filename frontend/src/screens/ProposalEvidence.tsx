// Only recorded results of the images named in this proposal.
import type { ObjectSet } from "@/api/types";
import { PictureFrame } from "./Picture";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import type { Program } from "@/lib/program";
import { go } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { ArchiveLink, GroundLinks } from "./ProposalGrounds";
import { expectedSides, type ExpectedRow } from "@/lib/imageChanges";

export function ProposalEvidence({ experimentId, data }: { experimentId: string; data: Program }) {
  const proposal = data.proposal;
  const found = useApi<
    ObjectSet<{
      images?: ExpectedRow[];
      missing?: string;
      base?: number | null;
      trial?: number | null;
      count_score?: number | null;
    }>
  >(
    proposal && data.expected_images?.length
      ? `/v1/experiments/${experimentId}/objects/figure?name=trial_expected&proposal=${proposal}`
      : null,
  );
  if (!proposal) return null;
  const f = found.previous ? null : found.data?.items[0];
  const rows = f?.images ?? [];
  const measured = f?.trial != null && rows.some((row) => row.trial != null);
  return (
    <section className="mt-1 flex min-w-0 flex-col gap-2 border-t border-line pt-2" data-targets="">
      {found.error && <span className="text-failed">{errorText(found.error)}</span>}
      {f?.missing && <span className="text-muted-foreground">{t(`missing.${f.missing}`)}</span>}
      {rows.length > 0 && (
        <>
          <header className="flex flex-wrap items-baseline gap-x-3">
            <b>{t(measured ? "edit.checkedTargets" : "edit.targets", { count: rows.length })}</b>
            {f?.base != null && (
              <span className="text-small text-muted-foreground">
                {measured && f.trial != null
                  ? t("change.link", { before: f.base, after: f.trial })
                  : t("edit.current", { trial: f.base })}
              </span>
            )}
            {f?.count_score != null && (
              <span className="text-xs text-muted-foreground">
                {t("change.threshold", { score: f.count_score })}
              </span>
            )}
          </header>
          <div
            className={`grid min-w-0 gap-2 ${measured ? "grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))]" : "grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))]"}`}
          >
            {rows.map((row, index) => {
              const sides = expectedSides(row, f?.base, f?.trial);
              const paired = sides.length === 2;
              const height = paired ? "10rem" : "11rem";
              const src = `/v1/experiments/${experimentId}/images/${row.sha}?width=640`;
              const title = t(measured ? "edit.measuredExample" : "edit.example", { n: index + 1 });
              return (
                <button
                  type="button"
                  key={row.sha}
                  data-target={row.sha}
                  onClick={() =>
                    go({
                      screen: "objects",
                      experimentId,
                      type: "figure",
                      id: null,
                      where: { name: "trial_expected", proposal, image: row.sha },
                      title,
                    })
                  }
                  className="flex min-w-0 cursor-pointer flex-col gap-1 rounded-md border border-line bg-sheet p-2 text-left hover:border-action focus-visible:outline-action"
                >
                  <span className="flex w-full flex-wrap items-center justify-between gap-1 text-small">
                    <b className="text-action">{title} ›</b>
                    {paired && row.came ? (
                      <b
                        className={
                          row.came === "fewer"
                            ? "text-annotated-ink"
                            : row.came === "more"
                              ? "text-failed"
                              : ""
                        }
                        title={t(`expected.came.${row.came}`)}
                      >
                        {t("change.errorsLabel")} {sides[0].result.errors} →{" "}
                        {sides[1].result.errors}
                      </b>
                    ) : row.base ? (
                      <span>{t("change.errors", { count: row.base.errors })}</span>
                    ) : (
                      <span>{t("expected.baseNotScored")}</span>
                    )}
                  </span>
                  {sides.length > 0 ? (
                    <span
                      className={`grid w-full min-w-0 gap-1 ${paired ? "grid-cols-2" : "grid-cols-1"}`}
                    >
                      {sides.map(({ trial, result }) => {
                        const label = t("trial.number", { number: trial });
                        return (
                          <span
                            key={trial}
                            data-image-side={trial}
                            className="flex min-w-0 flex-col gap-0.5"
                          >
                            <span
                              className="flex w-full items-center justify-center overflow-hidden rounded bg-backdrop"
                              style={{ height }}
                            >
                              <PictureFrame
                                result={result}
                                src={src}
                                label={label}
                                mode="prediction"
                                height={height}
                              />
                            </span>
                            {(paired || measured) && (
                              <span className="text-center text-xs">{label}</span>
                            )}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <img className="h-44 w-full object-contain" src={src} alt={title} />
                  )}
                  <span
                    className="line-clamp-2 text-small [overflow-wrap:anywhere]"
                    title={row.change}
                  >
                    {row.change}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-small">
        {data.grounds?.length ? (
          <details className="min-w-0 open:order-last open:basis-full">
            <summary className="cursor-pointer text-action">
              {t("path.grounds", { count: data.grounds.length })}
            </summary>
            <GroundLinks experimentId={experimentId} grounds={data.grounds} />
          </details>
        ) : null}
        <ArchiveLink experimentId={experimentId} proposal={proposal} />
      </div>
    </section>
  );
}
