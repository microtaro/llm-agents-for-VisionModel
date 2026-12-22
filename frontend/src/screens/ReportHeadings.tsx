import { Combine, Scissors } from "lucide-react";
import { Fragment, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import {
  editHeading,
  grouped,
  reference,
  saveHeadings,
  suggested,
  type Group,
  type Headings,
  type ReportEvent,
} from "@/lib/reportGroups";
import { field, muted, panel } from "./WorkSelection";

export function rangeTitle({ reports }: Group) {
  const first = reports.at(-1)!.report.number;
  const last = reports[0].report.number;
  return first === last
    ? t("desk.reportNo", { number: first })
    : t("trailRead.range", { first, last });
}

export function ReportHeadings({
  id,
  rows,
  saved,
  close,
}: {
  id: string;
  rows: ReportEvent[];
  saved: Headings;
  close: (updated?: Headings) => void;
}) {
  const [draft, edit] = useState(saved);
  const groups = grouped(rows, draft).filter((g) => g.kind === "group");
  const save = () => {
    try {
      close(saveHeadings(id, draft));
    } catch {
      toast.error(t("trailRead.saveError"));
    }
  };
  return (
    <div className="flex min-w-0 flex-col gap-2" data-heading-editor="">
      <p className={"m-0 " + muted}>{t("trailRead.local")}</p>
      {groups.map((group, i) => {
        const [head] = group.reports;
        const title = draft[reference(head)]?.title;
        const newer = groups[i - 1]?.reports.at(-1);
        return (
          <Fragment key={group.key}>
            {newer && (
              <Button
                className="min-h-10 self-center"
                onClick={() => edit(editHeading(draft, newer, { older: reference(head) }))}
              >
                <Combine aria-hidden className="size-4" />
                {t("trailRead.join", { newer: newer.report.number, older: head.report.number })}
              </Button>
            )}
            <div className={panel + " flex flex-col gap-2"}>
              <label className="flex min-w-0 flex-col gap-1.5 font-semibold">
                {rangeTitle(group)}
                <textarea
                  rows={2}
                  value={title ?? suggested(head)}
                  placeholder={suggested(head)}
                  className={field + " w-full resize-y cursor-text bg-surface"}
                  onChange={(event) =>
                    edit(editHeading(draft, head, { title: event.target.value }))
                  }
                />
              </label>
              {title != null && (
                <Button
                  className="min-h-9 self-start"
                  variant="link"
                  onClick={() => edit(editHeading(draft, head, { title: undefined }))}
                >
                  {t("trailRead.restore")}
                </Button>
              )}
              {group.reports.length > 1 &&
                group.reports.map((row, j) => {
                  const before = group.reports[j - 1];
                  return (
                    <Fragment key={row.key}>
                      {before && (
                        <Button
                          className="min-h-10 self-center"
                          onClick={() => edit(editHeading(draft, before, { older: undefined }))}
                        >
                          <Scissors aria-hidden className="size-4" />
                          {t("trailRead.divide", {
                            newer: before.report.number,
                            older: row.report.number,
                          })}
                        </Button>
                      )}
                      <div className={muted}>
                        <b>{t("desk.reportNo", { number: row.report.number })}</b> {suggested(row)}
                      </div>
                    </Fragment>
                  );
                })}
            </div>
          </Fragment>
        );
      })}
      <div className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-line bg-sheet py-2">
        <Button className="min-h-10" onClick={() => close()}>
          {t("common.cancel")}
        </Button>
        <Button className="min-h-10" variant="primary" onClick={save}>
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}
