// One val_select image of a trial as the evaluator judged its objects (definition 10; the server's
// figure "image", detection.judged): the picture with the true objects and the objects given from
// a score a person moves, the counts at that score, and every object with how it was judged.
// Opened large from a wrong image (the results tab), or shown as a figure.
import { type ReactNode, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { t } from "@/i18n";
import { errorText } from "@/lib/errorText";
import { figureTitle, useTaskAxes } from "@/lib/figures";
import {
  atScore,
  type GivenObject,
  type ImageFigure,
  type Mark,
  MARK_STYLE,
  reach,
  type TrueObject,
  WRONG_KINDS,
} from "@/lib/judged";
import { go } from "@/lib/route";
import { useApi } from "@/lib/useApi";
import { textOf } from "@/lib/values";

// How much of a region's color is laid over the image (the grid's REGION_OPACITY).
const REGION_OPACITY = 0.35;
const two = (value: number) => value.toFixed(2);

interface Drawn {
  key: string;
  object: TrueObject | GivenObject;
  mark: Mark;
  title: string;
}

/** The picture with its objects drawn: each box over a dark halo (seen on light and dark images
 * alike), its region painted; the object a person points at in its list stands out. */
function Picture({
  src,
  size,
  drawn,
  focus,
  caption,
}: {
  src: string;
  size: [number, number];
  drawn: Drawn[];
  focus: string | null;
  caption: string;
}) {
  const [width, height] = size;
  const named = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  // About 2 screen pixels when the picture is about 640px across.
  const stroke = Math.max(width, height) / 320;
  // The focused object drawn last, over the others.
  const ordered = focus
    ? [...drawn.filter((d) => d.key !== focus), ...drawn.filter((d) => d.key === focus)]
    : drawn;
  const faded = (d: Drawn) => (focus && d.key !== focus ? 0.25 : 1);
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block max-h-[calc(100vh-11rem)] w-full rounded-sm bg-backdrop"
      role="img"
      aria-label={caption}
    >
      <image href={src} x={0} y={0} width={width} height={height} />
      {ordered.map((d) => {
        const region = d.object.mask;
        if (!region) return null;
        const [x0, y0, x1, y1] = region.box;
        return (
          <g key={`region-${d.key}`} opacity={faded(d)}>
            <mask id={`${named}-${d.key}`}>
              <image
                href={region.src}
                x={x0}
                y={y0}
                width={x1 - x0}
                height={y1 - y0}
                preserveAspectRatio="none"
                style={{ imageRendering: "pixelated" }}
              />
            </mask>
            <rect
              x={x0}
              y={y0}
              width={x1 - x0}
              height={y1 - y0}
              fill={MARK_STYLE[d.mark].color}
              fillOpacity={REGION_OPACITY}
              mask={`url(#${named}-${d.key})`}
            />
          </g>
        );
      })}
      {ordered.map((d) => {
        const [x0, y0, x1, y1] = d.object.box;
        const line = d.key === focus ? stroke * 2 : stroke;
        const shape = {
          x: x0,
          y: y0,
          width: Math.max(0, x1 - x0),
          height: Math.max(0, y1 - y0),
          fill: "none",
        };
        return (
          <g key={d.key} opacity={faded(d)}>
            <title>{d.title}</title>
            <rect {...shape} stroke="rgba(0, 0, 0, 0.55)" strokeWidth={line * 2.2} />
            <rect
              {...shape}
              stroke={MARK_STYLE[d.mark].color}
              strokeWidth={line}
              strokeDasharray={MARK_STYLE[d.mark].dashed ? `${line * 3} ${line * 2}` : undefined}
            />
          </g>
        );
      })}
    </svg>
  );
}

/** A mark's line as the legend and the lists show it. */
function Swatch({ mark }: { mark: Mark }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-2.5 w-4 shrink-0 rounded-sm border-2"
      style={{
        borderColor: MARK_STYLE[mark].color,
        borderStyle: MARK_STYLE[mark].dashed ? "dashed" : "solid",
      }}
    />
  );
}

function truthText(object: TrueObject, mark: "found" | "missed", iou: number): string {
  if (mark === "found")
    return t("judged.foundAt", {
      score: two(object.found_at ?? 0),
      overlap: two(object.overlap ?? 0),
    });
  return object.found_at === null
    ? t("judged.missedNever", { iou: two(iou) })
    : t("judged.missedAt", { score: reach(object.found_at).toFixed(2) });
}

function givenText(object: GivenObject): string {
  return t("judged.givenRow", {
    score: two(object.score),
    judged: object.judged === "hit" ? t("judged.hit") : t(`figure.errorKind.${object.judged}`),
    overlap: two(object.overlap ?? 0),
  });
}

/** One row of a list: pointing at it (or tabbing to it) makes its object stand out. */
function Row({
  id,
  mark,
  label,
  text,
  onFocus,
}: {
  id: string;
  mark: Mark;
  label: string;
  text: string;
  onFocus: (key: string | null) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="flex w-full items-baseline gap-2 rounded-sm px-1 py-0.5 text-left text-small hover:bg-hover focus-visible:bg-hover"
        onMouseEnter={() => onFocus(id)}
        onMouseLeave={() => onFocus(null)}
        onFocus={() => onFocus(id)}
        onBlur={() => onFocus(null)}
      >
        <Swatch mark={mark} />
        <span className="font-semibold">{label}</span>
        <span className="text-muted-foreground">{text}</span>
      </button>
    </li>
  );
}

export function JudgedImage({
  experimentId,
  figure,
  chosen,
  onChoose,
}: {
  experimentId: string;
  figure: ImageFigure;
  /** The lowest score kept by the one showing images one after another (null: the scoring's);
   * without it, the image keeps its own. */
  chosen?: number | null;
  onChoose?: (score: number | null) => void;
}) {
  const [own, setOwn] = useState<number | null>(null);
  const score = (chosen !== undefined ? chosen : own) ?? figure.count_score;
  const setScore = onChoose ?? setOwn;
  const [focus, setFocus] = useState<string | null>(null);
  const now = atScore(figure, score);
  const drawn: Drawn[] = [
    ...now.truths.map(({ object, mark }, i) => ({
      key: `t${i}`,
      object,
      mark,
      title: t("judged.boxTitle", { label: object.label, what: t(`judged.mark.${mark}`) }),
    })),
    ...now.given.map(({ object, mark }, i) => ({
      key: `g${i}`,
      object,
      mark,
      title: t("judged.boxTitle", { label: object.label, what: givenText(object) }),
    })),
  ];
  const wrongKinds = WRONG_KINDS.filter((k) => now.byKind[k] > 0)
    .map((k) => t("judged.kindCount", { kind: t(`figure.errorKind.${k}`), count: now.byKind[k] }))
    .join(t("text.list"));
  const section = (title: ReactNode, rows: ReactNode) => (
    <section className="flex min-w-0 flex-col gap-1">
      <h4 className="m-0 text-body font-semibold">{title}</h4>
      <ul className="m-0 flex list-none flex-col p-0">{rows}</ul>
    </section>
  );
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
      <Picture
        src={`/v1/experiments/${experimentId}/images/${figure.sha}?width=1024`}
        size={figure.size}
        drawn={drawn}
        focus={focus}
        caption={t("judged.title", { trial: figure.trial })}
      />
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-2 text-body">
            <span className="shrink-0">{t("judged.score")}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={score}
              onChange={(e) => setScore(Number(e.target.value))}
              className="min-w-0 flex-1 accent-primary"
            />
            <span className="w-10 text-right tabular-nums">{two(score)}</span>
          </label>
          <p className="m-0 text-small text-muted-foreground">
            {t("judged.scoreHelp", { score: two(figure.count_score), iou: two(figure.iou) })}
          </p>
          {score !== figure.count_score && (
            <Button
              size="small"
              variant="link"
              className="self-start"
              onClick={() => setScore(null)}
            >
              {t("judged.reset", { score: two(figure.count_score) })}
            </Button>
          )}
        </div>
        <ul className="m-0 grid list-none grid-cols-2 gap-x-3 gap-y-1 p-0 text-small">
          {(["found", "missed", "hit", "wrong"] as const).map((mark) => (
            <li key={mark} className="flex items-center gap-1.5">
              <Swatch mark={mark} />
              {t(`judged.mark.${mark}`)}
              <span className="tabular-nums font-semibold">{now[mark]}</span>
            </li>
          ))}
        </ul>
        {wrongKinds && (
          <p className="m-0 text-small">{t("judged.wrongKinds", { kinds: wrongKinds })}</p>
        )}
        {section(
          t("judged.truths", { count: now.truths.length }),
          now.truths.map(({ object, mark }, i) => (
            <Row
              key={`t${i}`}
              id={`t${i}`}
              mark={mark}
              label={object.label}
              text={truthText(object, mark, figure.iou)}
              onFocus={setFocus}
            />
          )),
        )}
        {section(
          t("judged.given", { count: now.given.length, score: two(score) }),
          now.given.length ? (
            now.given.map(({ object, mark }, i) => (
              <Row
                key={`g${i}`}
                id={`g${i}`}
                mark={mark}
                label={object.label}
                text={givenText(object)}
                onFocus={setFocus}
              />
            ))
          ) : (
            <li className="text-small text-muted-foreground">{t("judged.none")}</li>
          ),
        )}
      </div>
    </div>
  );
}

/** A wrong image opened large, with the page's others before and after it. */
export function JudgedDialog({
  experimentId,
  trial,
  shas,
  start,
  total,
  at,
  onMove,
  onClose,
}: {
  experimentId: string;
  trial: number;
  /** The images of the page the person opened it from, in its order. */
  shas: string[];
  /** Where the page starts among all the wrong images, and how many there are. */
  start: number;
  total: number;
  at: number | null;
  onMove: (at: number) => void;
  onClose: () => void;
}) {
  const sha = at === null ? null : shas[at];
  const axes = useTaskAxes(experimentId);
  // The lowest score a person chose stays while they go from image to image.
  const [chosen, setChosen] = useState<number | null>(null);
  const query = sha
    ? new URLSearchParams({ name: "trial_image", trial: String(trial), image: sha })
    : null;
  const found = useApi<{ items: Record<string, unknown>[] }>(
    query ? `/v1/experiments/${experimentId}/objects/figure?${query}` : null,
  );
  const figure = found.data?.items[0];
  let body: ReactNode;
  if (found.error) body = <p className="m-0 text-failed">{errorText(found.error)}</p>;
  else if (!figure) body = <p className="m-0 text-muted-foreground">{t("judged.loading")}</p>;
  else if (figure.missing)
    body = <p className="m-0 text-muted-foreground">{t(`missing.${textOf(figure.missing)}`)}</p>;
  else
    body = (
      <JudgedImage
        key={textOf(figure.sha)}
        experimentId={experimentId}
        figure={figure as unknown as ImageFigure}
        chosen={chosen}
        onChoose={setChosen}
      />
    );
  return (
    <Dialog
      open={at !== null}
      onOpenChange={(open) => {
        if (!open) {
          setChosen(null);
          onClose();
        }
      }}
      title={t("judged.title", { trial })}
      full
      footer={
        at !== null && (
          <div className="flex flex-wrap items-center gap-3">
            {/* Pointing at it: the image opens on the right as a figure, and what the person
                writes to the steward goes with it (definition 10: what the right shows goes to
                the worker). */}
            <Button
              size="small"
              onClick={() => {
                const where = { name: "trial_image", trial, image: shas[at] };
                setChosen(null);
                onClose();
                go({
                  screen: "objects",
                  experimentId,
                  type: "figure",
                  where,
                  id: null,
                  title: figureTitle(where, axes),
                });
              }}
            >
              {t("judged.talk")}
            </Button>
            <span className="text-small text-muted-foreground">
              {t("judged.position", { at: start + at + 1, total })}
            </span>
            <Button size="small" disabled={at === 0} onClick={() => onMove(at - 1)}>
              {t("judged.before")}
            </Button>
            <Button size="small" disabled={at >= shas.length - 1} onClick={() => onMove(at + 1)}>
              {t("judged.after")}
            </Button>
          </div>
        )
      }
    >
      <div className="p-4">{body}</div>
    </Dialog>
  );
}
