import { useState } from "react";
import { ZoomIn } from "lucide-react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { selectionRoute, type ExpectedRow } from "@/lib/imageChanges";
import { go } from "@/lib/route";
import { Picture } from "./Picture";

/** Only a recorded trial can occupy the last column. Before the decision the person
 * sees the untouched photo, its truth, and the reference result. */
function ExpectedImage({
  experimentId,
  figure,
  row,
  multiple,
}: {
  experimentId: string;
  figure: Record<string, unknown>;
  row: ExpectedRow;
  multiple: boolean;
}) {
  const [zoom, setZoom] = useState(false);
  const [origin, point] = useState("50% 50%");
  const trial = typeof figure.trial === "number" ? figure.trial : null;
  const baseline = row.base ?? row.trial;
  const src = `/v1/experiments/${experimentId}/images/${row.sha}`;
  const common = { src, origin, point, zoom, compact: multiple && !zoom };
  const title = row.sha.slice(0, 8);
  const proposal = typeof figure.proposal === "string" ? figure.proposal : null;
  const focus = () =>
    go({
      screen: "objects",
      experimentId,
      type: "figure",
      id: null,
      where: {
        name: "trial_expected",
        ...(trial ? { trial } : proposal ? { proposal } : {}),
        image: row.sha,
      },
      title: t("figure.trial_expected"),
    });
  return (
    <li
      data-expected={row.sha}
      className="@container flex min-w-0 flex-col gap-2 border-b border-line pb-3 last:border-0"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
        {multiple && (proposal || trial) ? (
          <Button size="small" variant="link" onClick={focus}>
            {title}… ›
          </Button>
        ) : (
          <span title={row.sha} className="font-mono text-xs text-muted-foreground">
            {title}…
          </span>
        )}
        {row.came ? (
          <b
            className={
              row.came === "fewer" ? "text-annotated-ink" : row.came === "more" ? "text-failed" : ""
            }
          >
            {t(`expected.came.${row.came}`)}　{row.base?.errors} → {row.trial?.errors}
          </b>
        ) : row.trial ? null : (
          <span>
            {trial
              ? t("expected.notScored")
              : typeof figure.state === "string"
                ? t(`work.box.state.${figure.state}`)
                : t("expected.notDecided")}
          </span>
        )}
        {typeof figure.count_score === "number" && (
          <span className="text-muted-foreground">
            {t("change.threshold", { score: figure.count_score })}
          </span>
        )}
        {row.comparison && (
          <Button
            variant="link"
            size="small"
            data-see-change={row.sha}
            onClick={() => {
              const q = row.comparison;
              if (q) go(selectionRoute(experimentId, q, q.category, q.image));
            }}
          >
            {t("change.inspect")}
          </Button>
        )}
        {baseline && (
          <Button
            className="ml-auto"
            size="small"
            variant={zoom ? "primary" : "default"}
            aria-pressed={zoom}
            onClick={() => setZoom(!zoom)}
          >
            <ZoomIn className="size-4" aria-hidden /> 2×
          </Button>
        )}
      </div>
      <p className="m-0 text-small [overflow-wrap:anywhere]">
        <b className="text-action">{t("change.forecast")}</b>　{row.change}
      </p>
      {baseline ? (
        <div
          data-images=""
          className={`grid min-w-0 grid-cols-1 gap-2 ${baseline.boxes ? "@min-[34rem]:grid-cols-3" : row.trial && row.base ? "@min-[26rem]:grid-cols-2" : ""}`}
        >
          {baseline.boxes && (!row.base || !row.trial) && (
            <Picture {...common} result={baseline} label={t("change.photo")} mode="photo" />
          )}
          {baseline.boxes && (
            <Picture {...common} result={baseline} label={t("change.truth")} mode="truth" />
          )}
          {row.base && (
            <Picture
              {...common}
              result={row.base}
              label={t("expected.base", { trial: String(figure.base) })}
              mode="prediction"
            />
          )}
          {row.trial && trial && (
            <Picture
              {...common}
              result={row.trial}
              label={t("trial.number", { number: trial })}
              mode="prediction"
            />
          )}
        </div>
      ) : (
        <img src={src} alt={title} className="max-h-64 max-w-full self-center object-contain" />
      )}
      {!row.base && (
        <span className="text-small text-muted-foreground">{t("expected.baseNotScored")}</span>
      )}
    </li>
  );
}

export function ExpectedImages({
  experimentId,
  figure,
}: {
  experimentId: string;
  figure: Record<string, unknown>;
}) {
  const rows = (figure.images as ExpectedRow[]) ?? [];
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {rows.map((row) => (
        <ExpectedImage
          key={row.sha}
          experimentId={experimentId}
          figure={figure}
          row={row}
          multiple={rows.length > 1}
        />
      ))}
    </ul>
  );
}
