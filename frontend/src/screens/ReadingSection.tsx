import { useState, type ReactNode } from "react";
import { Plus, Minus } from "lucide-react";

/** Keep the subject in place while an individual part opens. Defer expensive
 * figures until first inspection, then keep the selection while folded. */
export function ReadingSection({
  title,
  children,
  lazy = false,
}: {
  title: string;
  children: ReactNode;
  lazy?: boolean;
}) {
  const [loaded, setLoaded] = useState(!lazy);
  return (
    <details
      className="group/reading min-w-0 rounded-md border border-line bg-surface"
      onToggle={(e) => {
        if (e.currentTarget.open) setLoaded(true);
      }}
    >
      <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 rounded-md px-3 py-2 text-body font-semibold text-action hover:bg-hover [&::-webkit-details-marker]:hidden">
        {title}
        <Plus aria-hidden className="size-4 shrink-0 group-open/reading:hidden" />
        <Minus aria-hidden className="hidden size-4 shrink-0 group-open/reading:block" />
      </summary>
      <div className="mx-3 flex min-w-0 flex-col gap-3 border-t border-line py-3 text-body">
        {loaded && children}
      </div>
    </details>
  );
}
