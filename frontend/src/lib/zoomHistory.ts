import { useEffect, useId, useState } from "react";

/** One history entry for an enlarged view. Stepping through images edits that entry. */
export function useZoomHistory<T extends number | boolean | null>(
  closed: T,
): [T, (next: T) => void] {
  const key = useId();
  const [value, set] = useState(closed);
  useEffect(() => {
    const sync = () => set(history.state?.zoomOwner === key ? history.state.zoomValue : closed);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [key, closed]);
  return [
    value,
    (next) => {
      const ours = history.state?.zoomOwner === key;
      if (next === closed) {
        if (ours) history.back();
      } else {
        const state = { ...history.state, zoomOwner: key, zoomValue: next };
        if (ours) history.replaceState(state, "");
        else history.pushState(state, "");
      }
      set(next);
    },
  ];
}
