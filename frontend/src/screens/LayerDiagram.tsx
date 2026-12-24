import { useScreenFocus } from "@/lib/screenFocus";
// The two strips represent the recorded order of first use. Only a checked Linear
// declaration gets a drawing of actual connections, scoped to that one layer.
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { t } from "@/i18n";
import { measuredShape } from "@/lib/modelRead";
import { Button } from "@/components/ui/button";
import {
  type Layer,
  type MarkedLayer,
  type Structure,
  barHeight,
  layerIndex,
  networkOrder,
} from "@/lib/network";

const colors = {
  same: "var(--chart-1)",
  changed: "var(--processing)",
  removed: "var(--failed)",
  added: "var(--annotated)",
};

function Strip({
  number,
  model,
  rows,
  max,
  count,
  focus,
  point,
  separate,
}: {
  number: number;
  model: string | null | undefined;
  rows: MarkedLayer[];
  max: number;
  count: number;
  focus: string | undefined;
  point: (layer: MarkedLayer) => void;
  separate: boolean;
}) {
  if (!rows.length || !rows.every((item) => item.position != null)) return null;
  const active = rows.findIndex((row) => row.path === focus);
  const cursor = Math.max(0, active);
  const layer = rows[cursor];
  const at = (
    event: React.PointerEvent<HTMLButtonElement> | React.MouseEvent<HTMLButtonElement>,
  ) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    return layerIndex(event.clientX - left, width, rows.length);
  };
  const move = (n: number) => {
    point(rows[n]);
  };
  return (
    <div className="grid min-w-0 grid-cols-1 items-center gap-x-3 @min-[32rem]:grid-cols-[9rem_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs @min-[32rem]:flex-col @min-[32rem]:items-start">
        <b className="text-small">{t("trial.number", { number })}</b>
        <span className="max-w-full truncate text-muted-foreground" title={model ?? ""}>
          {model}
        </span>
        <span>{t("net.count", { count: rows.length })}</span>
      </div>
      <div
        className="flex min-w-0 flex-col gap-0.5 px-1.5"
        style={{ width: `${(rows.length / count) * 100}%`, minWidth: "min(3rem,100%)" }}
      >
        <button
          type="button"
          data-layer-order={number}
          className="relative h-[4.25rem] min-w-0 cursor-crosshair rounded border border-line bg-sheet focus-visible:outline-2 focus-visible:outline-action"
          aria-label={
            t("net.occurs", { model: model ?? t("trial.number", { number }) }) + " · " + layer.path
          }
          onPointerMove={(e) => {
            if (e.pointerType === "mouse" && e.buttons === 1) move(at(e));
          }}
          onKeyDown={(e) => {
            const next = {
              ArrowLeft: cursor - 1,
              ArrowRight: cursor + 1,
              Home: 0,
              End: rows.length - 1,
            }[e.key];
            if (next == null) return;
            e.preventDefault();
            move(Math.min(rows.length - 1, Math.max(0, next)));
          }}
          onClick={(e) => move(e.detail ? at(e) : cursor)}
        >
          <svg
            viewBox={`0 0 ${rows.length} 114`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-hidden rounded"
            aria-hidden
          >
            <path
              d={`M0,50 H${rows.length} M0,101 H${rows.length}`}
              stroke="var(--line)"
              vectorEffect="non-scaling-stroke"
              strokeDasharray="3 4"
              fill="none"
            />
            {rows.map((l, i) => {
              const h = barHeight(l.params, max);
              return (
                <g key={l.path} fill={colors[separate ? "same" : l.state]}>
                  <rect
                    x={i + 0.08}
                    y={101 - h}
                    width={0.84}
                    height={h}
                    opacity={separate || l.state === "same" ? 0.56 : 0.93}
                  />
                  <rect
                    x={i}
                    y={104}
                    width={1}
                    height={10}
                    opacity={separate || l.state === "same" ? 0.25 : 1}
                  />
                </g>
              );
            })}
          </svg>
          {active >= 0 && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 bg-current"
              style={{
                left: `${((active + 0.5) / rows.length) * 100}%`,
                color: colors[separate ? "same" : rows[active].state],
              }}
            >
              <span className="absolute left-1/2 top-0 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-current" />
            </span>
          )}
        </button>
        <span className="flex justify-between text-xs text-muted-foreground">
          <span>{rows[0].position}</span>
          {rows.length / count > 0.5 && <span>{t("net.axis")} →</span>}
          {rows.length > 1 && <span>{rows.at(-1)?.position}</span>}
        </span>
      </div>
    </div>
  );
}

export function LayerDiagram({
  data,
  select,
  separate = false,
}: {
  data: Structure;
  select: (path: string) => void;
  separate?: boolean;
}) {
  const { before, after, max } = useMemo(() => networkOrder(data), [data]);
  const [pointed, setPointed] = useState<{ old: boolean; path: string }>();
  const point = (row: MarkedLayer) => setPointed({ old: before.includes(row), path: row.path });
  const active =
    (pointed?.old ? before : after).find((row) => row.path === pointed?.path) ??
    after.find((l) => l.state !== "same") ??
    before.find((l) => l.state === "removed") ??
    after[0];
  const source = active && before.includes(active) ? data.base : data.trial;
  useScreenFocus(
    pointed && active && source != null
      ? {
          kind: "layer",
          title: t("side.layer", { trial: source, n: active.position ?? "", name: active.path }),
          trial: source,
          reference: active.path,
        }
      : undefined,
  );
  if (!active || !(before[0]?.position || after[0]?.position)) return null;
  const old = before.includes(active);
  const rows = old ? before : after;
  const position = rows.indexOf(active);
  const shared = {
    focus: active.path,
    separate,
    point,
    max,
    count: Math.max(before.length, after.length),
  };
  const states = separate
    ? []
    : (["added", "removed", "changed"] as const).filter(
        (k) => after.some((l) => l.state === k) || before.some((l) => l.state === k),
      );
  return (
    <div data-layer-diagram="" className="@container flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <b>
          {t("net.scale")} · 0 – {max.toLocaleString()}
        </b>
        {states.map((k) => (
          <span key={k} className="flex items-center gap-1">
            <i className="size-2 rounded-sm" style={{ background: colors[k] }} />
            {t(`net.${k}`)}
          </span>
        ))}
      </div>
      {data.base !== null && (
        <Strip number={data.base} model={data.base_model} rows={before} {...shared} />
      )}
      <Strip number={data.trial} model={data.about?.backbone} rows={after} {...shared} />
      <span className="text-xs text-muted-foreground">{t("modelRead.peek")}</span>
      <div
        className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2 rounded-md bg-sheet px-2 py-1.5 text-small tabular-nums"
        data-layer-position=""
      >
        <Button
          className="size-11 p-0"
          aria-label={t("modelRead.prev")}
          disabled={position === 0}
          onClick={() => point(rows[position - 1])}
        >
          <ChevronLeft aria-hidden className="size-5" />
        </Button>
        <div className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]" aria-live="polite">
          <Button
            variant="link"
            className="min-h-10 min-w-0 flex-wrap justify-start text-left text-small whitespace-normal"
            onClick={() => select(active.path)}
          >
            {t("trial.number", { number: old ? data.base! : data.trial })} · #{active.position}
            <span>
              {active.base_path && <>{active.base_path} → </>}
              {active.path}
            </span>
          </Button>
          <span className="text-xs text-muted-foreground">
            {active.kind} · {measuredShape(active)} ·{" "}
            {t("net.weights", { count: active.params.toLocaleString() })}
          </span>
        </div>
        <Button
          className="size-11 p-0"
          aria-label={t("modelRead.next")}
          disabled={position + 1 === rows.length}
          onClick={() => point(rows[position + 1])}
        >
          <ChevronRight aria-hidden className="size-5" />
        </Button>
      </div>
    </div>
  );
}

export function LinearPorts({ inputs, outputs }: { inputs: number; outputs: number }) {
  const small = inputs <= 10 && outputs <= 10;
  const nodes = (n: number) =>
    Array.from({ length: n }, (_, i) => 50 + ((i - (n - 1) / 2) * 84) / Math.max(n, 4));
  const left = small ? nodes(inputs) : [],
    right = small ? nodes(outputs) : [];
  return (
    <>
      <span className="font-semibold">{t("net.in", { n: inputs })}</span>
      {small ? (
        <svg aria-hidden viewBox="0 0 180 100" className="h-24 w-40 max-w-[45%]">
          {left.flatMap((y) =>
            right.map((z) => (
              <line
                key={`${y}/${z}`}
                x1="17"
                x2="163"
                y1={y}
                y2={z}
                stroke="var(--action)"
                strokeOpacity=".52"
                strokeWidth="1.5"
              />
            )),
          )}
          {left.map((y) => (
            <circle key={y} cx="17" cy={y} r={inputs > 7 ? 3.5 : 5.5} fill="var(--chart-1)" />
          ))}
          {right.map((y) => (
            <circle key={y} cx="163" cy={y} r={outputs > 7 ? 3.5 : 6} fill="var(--annotated)" />
          ))}
        </svg>
      ) : (
        <span aria-hidden>→</span>
      )}
      <b>{t("net.out", { n: outputs })}</b>
    </>
  );
}

export function LinearDiagram({ layer, detail = true }: { layer: Layer; detail?: boolean }) {
  const declared = layer.declaration;
  if (!declared) return null;
  const { inputs, outputs, code, line } = declared;
  return (
    <div
      data-linear=""
      className="flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded border border-line bg-sheet p-2 text-small"
    >
      {detail && (
        <div className="flex min-w-0 flex-col gap-1 @min-[40rem]:mr-6">
          <span className="text-xs text-muted-foreground">
            {t("net.layerCode")} · {t("edit.line", { n: line })}
          </span>
          <code className="[overflow-wrap:anywhere]">{code}</code>
        </div>
      )}
      <LinearPorts inputs={inputs} outputs={outputs} />
    </div>
  );
}
