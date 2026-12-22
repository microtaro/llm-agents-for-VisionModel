// The app: the library, the settings, an experiment's right or a set a worker showed in it (the
// workers beside them), by the URL hash (lib/route.ts). As annotation's App: the theme, the text
// size and the language follow what was chosen, and one watch of the line of work runs for every
// screen.
import { useEffect } from "react";
import { Toaster } from "sonner";
import { Stopped } from "@/components/Stopped";
import { t, useLang } from "@/i18n";
import { useRightScroll } from "@/lib/rightScroll";
import { backTarget, useRoute } from "@/lib/route";
import { applyTextSize, useTextSize } from "@/lib/textSize";
import { applyTheme, useTheme } from "@/lib/theme";
import { useWorkWatch } from "@/lib/workWatch";
import { ExperimentPlace } from "@/screens/ExperimentPlace";
import { Library } from "@/screens/Library";

export function App() {
  const route = useRoute();
  useRightScroll(route);
  // Settings occupy the right side of the place that opened them.
  const place = route.screen === "settings" ? backTarget() : route;
  const lang = useLang();
  const theme = useTheme();
  useEffect(() => applyTheme(theme), [theme]);
  const textSize = useTextSize();
  useEffect(() => applyTextSize(textSize), [textSize]);
  const stopped = useWorkWatch();
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <>
      {/* The app stopped (quit, or ended): said over every screen. */}
      {stopped && <Stopped title={t("quit.stopped")} />}
      {"experimentId" in place && route.screen !== "library" ? (
        <ExperimentPlace key={place.experimentId} experimentId={place.experimentId} route={route} />
      ) : (
        <Library route={route} />
      )}
      <Toaster position="bottom-right" richColors closeButton theme={theme} />
    </>
  );
}
