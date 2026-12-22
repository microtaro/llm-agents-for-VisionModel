import { Settings } from "lucide-react";
import { t } from "@/i18n";
import { formatRoute, go, type Route } from "@/lib/route";

const settings: Route = { screen: "settings" };

export function SettingsButton() {
  return (
    <a
      href={formatRoute(settings)}
      onClick={(event) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
          return;
        event.preventDefault();
        go(settings);
      }}
      aria-label={t("settings.title")}
      title={t("settings.title")}
      className="inline-flex size-8 items-center justify-center rounded-md border border-line bg-surface text-ink no-underline hover:bg-hover"
    >
      <Settings className="size-4" aria-hidden />
    </a>
  );
}
