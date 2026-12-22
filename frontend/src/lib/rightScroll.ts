import { useLayoutEffect } from "react";
import { currentEntry, type Route } from "./route";

/** The conversation scrolls independently. Restore the right column after its
 * cached or asynchronous content has regained the height it had when leaving. */
export function useRightScroll(route: Route) {
  useLayoutEffect(() => {
    const view = document.querySelector<HTMLElement>("[data-experiment-view]");
    if (!view) return;
    const saved = currentEntry()?.scroll;
    if (!saved) return;
    const restore = () => {
      const details = view.querySelectorAll("details");
      for (const i of saved.open) if (details[i]) details[i].open = true;
      let ready = saved.open.every((i) => !!details[i]);
      for (const [key, left, top] of saved.inner ?? []) {
        const el = Array.from(view.querySelectorAll<HTMLElement>("[data-restore]")).find(
          (e) => e.dataset.restore === key,
        );
        if (el) {
          el.scrollLeft = left;
          el.scrollTop = top;
        }
        if (!el || Math.abs(el.scrollLeft - left) > 2 || Math.abs(el.scrollTop - top) > 2)
          ready = false;
      }
      view.scrollTop = saved.top;
      if (window.scrollY !== saved.page) window.scrollTo({ top: saved.page });
      return (
        ready &&
        Math.abs(view.scrollTop - saved.top) < 2 &&
        (!saved.page || Math.abs(window.scrollY - saved.page) < 2)
      );
    };
    if (restore()) return;
    const watcher = new ResizeObserver(() => {
      if (restore()) stop();
    });
    const content = new MutationObserver(() => {
      if (restore()) stop();
    });
    const stop = () => {
      watcher.disconnect();
      content.disconnect();
    };
    content.observe(view, { childList: true, subtree: true });
    if (view.firstElementChild) watcher.observe(view.firstElementChild);
    window.addEventListener("wheel", stop, { once: true });
    window.addEventListener("touchstart", stop, { once: true });
    const timer = setTimeout(stop, 8000);
    return () => {
      stop();
      clearTimeout(timer);
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
  }, [route]);
}
