// Where the app keeps its records and how big they are (annotation's screens/SettingsStorage.tsx,
// whose files of images are annotation's own): the database, measured on disk.
import { t } from "@/i18n";
import { formatBytes } from "@/lib/bytes";
import { useApi } from "@/lib/useApi";

interface Storage {
  database: { path: string; bytes: number };
}

export function StorageSection() {
  const found = useApi<Storage>("/v1/storage");
  const storage = found.data;
  if (!storage) return null;
  return (
    <section
      aria-labelledby="settings-storage"
      className="flex flex-col gap-2 rounded-md border border-line bg-sheet p-4"
    >
      <h2 id="settings-storage" className="m-0 text-base">
        {t("settings.storage")}
      </h2>
      <dl className="m-0 grid grid-cols-[auto_auto_1fr] items-baseline gap-x-4 gap-y-1.5">
        <dt>{t("settings.storage.database")}</dt>
        <dd className="m-0 text-right tabular-nums">{formatBytes(storage.database.bytes)}</dd>
        <dd className="m-0 text-xs text-muted-foreground [overflow-wrap:anywhere]">
          {storage.database.path}
        </dd>
      </dl>
    </section>
  );
}
