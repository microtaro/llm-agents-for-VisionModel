// A declaration in the proposed program. Nothing here claims the layer ran.
import { ArrowDown, ArrowRight, LockKeyhole, Plus } from "lucide-react";
import { t } from "@/i18n";
import { channelScale, type DeclaredLayer, type Edit, type LayerChange } from "@/lib/program";
import { LinearPorts } from "./LayerDiagram";

type Scale = (n: number) => number;

function dimensions(block: DeclaredLayer) {
  if (block.dimensions) return block.dimensions.join(" → ");
  if (block.inputs && block.outputs) return `${block.inputs} → ${block.outputs}`;
  if (block.normalized_shape) return block.normalized_shape.join(" × ");
  if (block.kernel) return `${block.kernel} × ${block.kernel}`;
  return null;
}

// An operation symbol, not a plot of activation values or a measured shape.
function LayerIcon({ kind }: { kind: string }) {
  const points = [6, 16, 26];
  if (!["Flatten", "LayerNorm", "Linear"].includes(kind)) return null;
  return (
    <svg
      className="h-7 w-14 max-w-full"
      viewBox="0 0 64 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.35"
      aria-hidden
    >
      {kind === "Flatten" && (
        <>
          <path d="M5 4h24v24H5z M13 4v24 M21 4v24 M5 12h24 M5 20h24M34 16h11l-4-4m0 8 4-4" />
          <path d="M51 2h7v28h-7zM51 9h7m-7 7h7m-7 7h7" fill="currentColor" fillOpacity=".15" />
        </>
      )}
      {kind === "LayerNorm" && (
        <>
          <path d="M32 2v28" strokeDasharray="2 2" opacity=".6" />
          <path d="M7 15h50M7 10v10m50-10v10M15 26h34m-34-3v6m34-6v6" />
          {[10, 20, 28, 36, 44, 54].map((x) => (
            <circle key={x} cx={x} cy={15} r={2.7} fill="currentColor" />
          ))}
        </>
      )}
      {kind === "Linear" &&
        points.map((y) => (
          <g key={y}>
            {[10, 22].map((z) => (
              <path key={z} d={`M12 ${y} L52 ${z}`} opacity=".55" />
            ))}
            <circle cx={12} cy={y} r={3.2} fill="currentColor" />
          </g>
        ))}
      {kind === "Linear" &&
        [10, 22].map((y) => <circle key={y} cx={52} cy={y} r={4} fill="currentColor" />)}
    </svg>
  );
}

/** Align the unchanged declarations. A line occupies the gap before the insertion. */
export function Insertion({
  network,
  at,
  executed = false,
}: {
  network: LayerChange;
  at: number;
  executed?: boolean;
}) {
  const delta = network.after[at];
  const symbols = [
    ...new Set(
      network.after.flatMap((b) => b.dimensions ?? []).filter((v) => typeof v === "string"),
    ),
  ];
  return (
    <span className="@container flex min-w-0 flex-col gap-1.5" data-insertion={delta.kind}>
      {(["before", "after"] as const).map((side) => (
        <span
          key={side}
          className="flex min-w-0 flex-col gap-1 @min-[28rem]:flex-row @min-[28rem]:items-center"
        >
          <span className="shrink-0 text-xs text-muted-foreground @min-[28rem]:w-16">
            {t(side === "after" && executed ? "net.after" : `edit.${side}`)}
          </span>
          <span
            className="grid min-w-0 flex-1 items-center gap-2 [overflow-wrap:anywhere]"
            style={{ gridTemplateColumns: `repeat(${network.after.length},minmax(0,1fr))` }}
          >
            {network.after.map((layer, i) => {
              const added = i === at;
              if (side === "before" && added)
                return (
                  <span
                    key={i}
                    aria-hidden
                    className={
                      i > 0 && i + 1 < network.after.length ? "-mx-1 h-px bg-muted-foreground" : ""
                    }
                  />
                );
              const dims = dimensions(layer);
              return (
                <span
                  key={i}
                  title={layer.code}
                  className={`relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded border px-0.5 py-1 text-center text-xs tabular-nums ${added ? "border-action bg-selected text-action" : "border-line bg-sheet"}`}
                >
                  {i > 0 && (side === "after" || i !== 1 || at !== 0) && (
                    <ArrowRight
                      aria-hidden
                      className="absolute top-1/2 -left-1 size-3 -translate-x-1/2 -translate-y-1/2 text-muted-foreground"
                    />
                  )}
                  {side === "after" && <LayerIcon kind={layer.kind} />}
                  <b className="inline-flex flex-wrap items-center justify-center @min-[23rem]:text-small">
                    {added && <Plus aria-hidden className="size-3.5" />}
                    {layer.kind}
                  </b>
                  {dims && <span>{dims}</span>}
                </span>
              );
            })}
          </span>
        </span>
      ))}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <b className="text-action">
          {t("net.added")} · {delta.kind}
        </b>
        {delta.kind === "LayerNorm" && <span>{t("net.layerNorm")}</span>}
        {delta.params != null && (
          <span>{t("net.weights", { count: delta.params.toLocaleString() })}</span>
        )}
        {symbols.length > 0 && (
          <span className="ml-auto text-muted-foreground">
            {t("net.symbolic", { names: symbols.join(t("text.list")) })}
          </span>
        )}
      </span>
    </span>
  );
}

function LayerShape({ block, scale }: { block: DeclaredLayer; scale: Scale }) {
  const { inputs, outputs } = block;
  if (block.dimensions || block.normalized_shape)
    return (
      <span className="inline-flex flex-wrap items-center justify-center gap-2">
        <LayerIcon kind={block.kind} />
        <b>{dimensions(block)}</b>
      </span>
    );
  if (block.kind === "Conv2d" && inputs && outputs) {
    const a = scale(inputs),
      b = scale(outputs);
    return (
      <>
        <svg data-channels="" aria-hidden viewBox="0 0 100 44" className="h-11 w-28 max-w-full">
          <polygon
            points={`6,${22 - a} 94,${22 - b} 94,${22 + b} 6,${22 + a}`}
            fill="var(--chart-1)"
            fillOpacity=".25"
            stroke="var(--chart-1)"
          />
          <path
            d={`M6 ${22 - a} v${2 * a} M94 ${22 - b} v${2 * b}`}
            stroke="var(--chart-1)"
            strokeWidth="5"
          />
        </svg>
        <b>{t("review.channels", { inputs, outputs })}</b>
      </>
    );
  }
  if (block.kind === "Linear" && inputs && outputs)
    return (
      <span className="flex w-full flex-wrap items-center justify-center gap-x-2 text-small">
        <LinearPorts inputs={inputs} outputs={outputs} />
      </span>
    );
  if (block.kind === "ReLU")
    return (
      <svg className="h-12 w-24 max-w-full" viewBox="0 0 70 48" aria-hidden>
        <path d="M4 35 H66 M35 45 V2" stroke="var(--muted-foreground)" strokeWidth="1" />
        <path
          d="M4 35 H35 L65 5"
          stroke="var(--chart-1)"
          strokeWidth="3"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    );
  return <code>{block.code}</code>;
}

function Blocks({
  blocks,
  before,
  compact,
  scale,
}: {
  blocks: DeclaredLayer[];
  before?: boolean;
  compact: boolean;
  scale: Scale;
}) {
  if (!blocks.length) return null;
  if (compact)
    return (
      <span
        data-layer-strip=""
        className="flex min-w-0 flex-wrap items-center gap-1 text-xs tabular-nums"
      >
        <b className="mr-1 text-muted-foreground">{t(before ? "edit.before" : "edit.after")}</b>
        {blocks.map((block, i) => (
          <span key={i} className="inline-flex min-w-0 items-center gap-1">
            {i > 0 && <ArrowRight className="size-3 shrink-0" aria-hidden />}
            <span
              title={block.code}
              className={`flex min-w-0 flex-col items-center rounded border px-1.5 py-1 ${before ? "border-line bg-sheet" : "border-action/40 bg-selected"}`}
            >
              <b>{block.kind}</b>
              {(block.inputs || block.dimensions || block.normalized_shape) && (
                <span>{dimensions(block)}</span>
              )}
              {block.kernel && (
                <span>
                  {block.kernel} × {block.kernel}
                </span>
              )}
            </span>
          </span>
        ))}
      </span>
    );
  const multiple = blocks.length > 1;
  const horizontal = multiple && blocks.length <= 3 && blocks.every((b) => b.kind !== "Linear");
  return (
    <span
      data-layer-blocks=""
      className={`@container flex min-w-0 flex-col rounded border p-1.5 ${before ? "border-line bg-sheet" : "border-action/40 bg-selected"}`}
    >
      <span
        className={`flex min-w-0 flex-col items-stretch ${horizontal ? "@min-[24rem]:flex-row" : ""}`}
      >
        {blocks.map((block, i) => (
          <span key={i} className="contents">
            {i > 0 && (
              <ArrowDown
                aria-hidden
                className={`size-4 shrink-0 self-center text-action ${horizontal ? "@min-[24rem]:-rotate-90" : ""}`}
              />
            )}
            <span
              data-declaration={block.kind}
              title={block.code}
              className={`flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-center text-xs ${multiple ? "rounded border border-line bg-surface px-1 py-1.5" : ""}`}
            >
              <span className="flex flex-wrap items-center justify-center gap-x-1.5">
                <b className={multiple ? "text-small" : ""}>{block.kind}</b>
                {block.kernel && (
                  <span>
                    {block.kernel} × {block.kernel}
                  </span>
                )}
                {!multiple && block.params != null && (
                  <span>{t("net.weights", { count: block.params.toLocaleString() })}</span>
                )}
                {!multiple && (
                  <span className="text-muted-foreground">{t("edit.line", { n: block.line })}</span>
                )}
              </span>
              <LayerShape block={block} scale={scale} />
              {multiple && block.params != null && (
                <span className="text-muted-foreground">
                  {t("net.weights", { count: block.params.toLocaleString() })}
                </span>
              )}
              {multiple && (
                <span className="text-muted-foreground">{t("edit.line", { n: block.line })}</span>
              )}
            </span>
          </span>
        ))}
      </span>
    </span>
  );
}

export function LayerPreview({
  edit,
  network,
  expanded,
}: {
  edit: Edit;
  network: LayerChange;
  expanded: boolean;
}) {
  const { before, after, sites, frozen } = network;
  const compact =
    !expanded &&
    (before.length + after.length > 4 ||
      [before, after].some((side) => side.length > 1 && side.some((b) => b.kind === "Linear")));
  const scale = channelScale(network);
  const addition = after.length <= 4 ? (network.inserted ?? null) : null;
  const operation = edit.before === null ? "added" : edit.after === null ? "removed" : "changed";
  return (
    <span
      data-layer-change=""
      className="flex min-w-0 flex-col gap-1.5 text-small [overflow-wrap:anywhere]"
    >
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="rounded bg-track px-1.5 text-xs">{t(`net.${operation}`)}</span>
        <b>{edit.field}</b>
        {frozen.length > 0 && (
          <span className="ml-auto flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <LockKeyhole className="size-3 shrink-0" aria-hidden />
            {t("review.frozen", { names: frozen.join(", ") })}
          </span>
        )}
      </span>
      {addition != null ? (
        <Insertion network={network} at={addition} />
      ) : (
        <>
          <Blocks blocks={before} before scale={scale} compact={compact} />
          {edit.before !== null && !before.length && (
            <code className="text-xs">{String(edit.before)}</code>
          )}
          {operation === "changed" && !compact && (
            <ArrowDown className="size-4 self-center text-muted-foreground" aria-hidden />
          )}
          <Blocks blocks={after} scale={scale} compact={compact} />
        </>
      )}
      {edit.after !== null && !after.length && (
        <code className="text-xs">{String(edit.after)}</code>
      )}
      {!compact &&
        sites.map(({ line, method, code }, i) => (
          <span key={i} className="flex flex-wrap items-center gap-x-2 text-xs">
            <span className="text-muted-foreground">
              {method} · {t("edit.line", { n: line })}
            </span>
            <code>{code}</code>
          </span>
        ))}
    </span>
  );
}
