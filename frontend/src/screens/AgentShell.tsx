// The frame of a place (annotation's screens/AgentShell.tsx): the workers and the talk on one
// side, the right on the other (chosen at its top or by what the steward shows), the line between
// them dragged (or ← →) to change the width. Wide: one screen tall, each side scrolling on its
// own; narrow: the workers and the talk above, the page scrolling.
import { MessageSquare } from "lucide-react";
import type { ReactNode } from "react";
import { t } from "@/i18n";
import { inspectRight } from "@/lib/route";
import { useSideLayout } from "@/lib/viewState";

const MIN = 260;
const MAX = 640;
const clampWidth = (width: number) => Math.round(Math.min(MAX, Math.max(MIN, width)));

export function AgentShell({
  side,
  rightKey,
  children,
}: {
  side: ReactNode;
  rightKey?: string;
  children: ReactNode;
}) {
  const [layout, setLayout] = useSideLayout();
  const width = layout.folded ? 84 : layout.width;
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const line = event.currentTarget;
    line.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) =>
      setLayout({ width: clampWidth(layout.right ? window.innerWidth - e.clientX : e.clientX) });
    const up = () => {
      line.removeEventListener("pointermove", move);
      line.removeEventListener("pointerup", up);
    };
    line.addEventListener("pointermove", move);
    line.addEventListener("pointerup", up);
  };
  return (
    <div
      className={`flex min-h-screen flex-col bg-background min-[1000px]:h-screen ${layout.right ? "min-[1000px]:flex-row-reverse" : "min-[1000px]:flex-row"}`}
      style={{ "--side-w": `${width}px` } as React.CSSProperties}
    >
      <div
        className={`flex min-h-0 shrink-0 flex-col border-line max-[999px]:border-b min-[1000px]:w-(--side-w) ${layout.right ? "min-[1000px]:border-l" : "min-[1000px]:border-r"}`}
      >
        {side}
      </div>
      {!layout.folded && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={t("side.split")}
          aria-valuenow={width}
          aria-valuemin={MIN}
          aria-valuemax={MAX}
          tabIndex={0}
          onPointerDown={drag}
          onKeyDown={(e) => {
            const by = e.key === "ArrowLeft" ? -20 : e.key === "ArrowRight" ? 20 : 0;
            if (!by) return;
            e.preventDefault();
            setLayout({ width: clampWidth(width + (layout.right ? -by : by)) });
          }}
          // A line in its middle, so the two sides are told apart; the whole handle in the
          // action colour when touched.
          className="w-1.5 shrink-0 cursor-col-resize bg-[linear-gradient(var(--color-line),var(--color-line))] bg-[length:1px_100%] bg-center bg-no-repeat hover:bg-action focus-visible:bg-action focus-visible:outline-none max-[999px]:hidden"
        />
      )}
      {/* Reserve the gutter so opening a long detail cannot wrap the location
          row and move Back. Narrow screens scroll the document instead. */}
      <div
        key={rightKey}
        data-experiment-view=""
        onPointerDownCapture={inspectRight}
        onKeyDownCapture={inspectRight}
        onWheelCapture={inspectRight}
        className="min-w-0 flex-1 max-[999px]:pb-16 min-[1000px]:overflow-y-auto min-[1000px]:[scrollbar-gutter:stable]"
      >
        {children}
      </div>
      {/* Narrow (one column): the talk is at the top; a press brings its input back from
        anywhere below. */}
      <button
        type="button"
        onClick={() => {
          setLayout({ folded: false });
          window.scrollTo({ top: 0, behavior: "smooth" });
          requestAnimationFrame(() => {
            document
              .querySelector<HTMLTextAreaElement>("form textarea")
              ?.focus({ preventScroll: true });
          });
        }}
        aria-label={t("side.toTalk")}
        title={t("side.toTalk")}
        // A small round button, not a wide one (a wide one covered the controls below it).
        className="fixed right-2 bottom-2 z-40 grid size-11 cursor-pointer place-items-center rounded-full border border-line bg-sheet text-ink shadow-md min-[1000px]:hidden"
      >
        <MessageSquare className="size-5" aria-hidden />
      </button>
    </div>
  );
}
