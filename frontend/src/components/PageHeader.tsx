import { usePlanHistory } from "@/lib/planVersions";
import { useEffect, type ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backTitle, detailBackTarget, goBack } from "@/lib/route";
import { t } from "@/i18n";

function useEscapeBack() {
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== "Escape" ||
        e.defaultPrevented ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.isComposing ||
        document.querySelector(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
        ) ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable=true],[role=separator]"))
      )
        return;
      if (goBack()) e.preventDefault();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
}

function BackButton({ label }: { label: string }) {
  return (
    <Button
      data-back=""
      aria-keyshortcuts="Escape"
      aria-label={label}
      title={label}
      size="small"
      className="min-h-9 min-w-0 max-w-full px-2 text-left font-medium whitespace-normal text-action [overflow-wrap:anywhere] hover:border-action pointer-coarse:min-h-[44px]"
      onClick={goBack}
    >
      <ArrowLeft className="size-4 shrink-0" aria-hidden />
      {label}
    </Button>
  );
}

/** The location and the open item are separate rows. Keep both in view,
 * even when the location wraps or a long title needs another line. */
export function PageHeader({
  children,
  detail,
  stages,
}: {
  children: ReactNode;
  detail?: ReactNode;
  stages?: ReactNode;
}) {
  const { version } = usePlanHistory();
  useEscapeBack();
  const target = detailBackTarget();
  return (
    <header className="@container/header sticky top-0 z-30 bg-sheet">
      <div
        data-location=""
        className="flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b border-line px-3 py-2.5 sm:px-5"
      >
        {children}
      </div>
      {detail != null && (
        <div
          data-detail=""
          className="flex min-h-7.5 flex-wrap items-center gap-x-3.5 gap-y-1 border-b-2 border-action bg-surface px-3 py-2 text-heading font-semibold [overflow-wrap:anywhere] sm:px-5"
        >
          {stages}
          <div
            className={`flex min-w-0 max-w-full flex-wrap items-center gap-x-3.5 gap-y-1 ${target ? "basis-full" : "ml-auto"}`}
          >
            {target && <BackButton label={t("nav.return", { name: backTitle(target, version) })} />}
            {stages ? (
              <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1.5 text-right text-body text-muted-foreground">
                {detail}
              </div>
            ) : (
              detail
            )}
          </div>
        </div>
      )}
    </header>
  );
}
