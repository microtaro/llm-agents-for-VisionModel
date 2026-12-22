// The same fixed examples a person and the worker see, with their true output.
import { BoxedImage, type GridBox } from "@/components/charts";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";
import { go } from "@/lib/route";
import { textOf } from "@/lib/values";

interface Shown {
  sha: string;
  size?: [number, number];
  boxes?: GridBox[];
  caption: { actual?: string };
  split: string;
  note?: string;
  values?: Record<string, string>[];
}


export function ValuesTable({ values }: { values: Record<string, string>[] }) {
  const fields = [...new Set(values.flatMap((one) => Object.keys(one)))];
  // A value on one line: a narrow column broke "RY3136" a letter a line. The table scrolls
  // sideways in its own box instead.
  const cell = "px-1.5 py-0.5 text-left align-top whitespace-nowrap";
  return (
    <div className="min-w-0 overflow-x-auto">
      <table className="border-collapse text-note">
        <thead>
          <tr className="border-b border-line text-muted-foreground">
            {fields.map((field) => (
              <th key={field} className={cell}>
                {field}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {values.map((one, row) => (
            // An object's values have no id of their own; their place is their order.
            <tr key={row} className="border-b border-line">
              {fields.map((field) => (
                <td key={field} className={cell}>
                  {one[field] ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}


function SampleTruth({ image }: { image: Shown }) {
  const nothing = image.values ? image.values.length === 0 : !textOf(image.caption.actual);
  if (nothing) return <span className="text-small font-semibold">{t("planSamples.nothing")}</span>;
  if (image.values) return <ValuesTable values={image.values} />;
  return <span className="text-small font-semibold">{textOf(image.caption.actual)}</span>;
}

export function openSample(experimentId: string, plan: number, image?: string) {
  go({
    screen: "objects",
    experimentId,
    type: "figure",
    id: null,
    where: { name: "plan_samples", plan, ...(image ? { image } : {}) },
    title: t("sample.plan", { id: plan }),
  });
}

export function SampleGrid({
  experimentId,
  figure,
  archived,
  legend,
}: {
  experimentId: string;
  figure: Record<string, unknown>;
  archived: boolean;
  legend: React.ReactNode;
}) {
  const images = (figure.images as Shown[] | undefined) ?? [];
  const plan = typeof figure.plan === "number" ? figure.plan : null;
  const training = figure.name === "data_samples";
  const canOpen = !archived && (training || plan !== null);
  function open(image?: string) {
    if (training) {
      go({
        screen: "objects",
        experimentId,
        type: "figure",
        id: null,
        where: {
          name: "data_samples",
          ...(typeof figure.label === "string" ? { label: figure.label } : {}),
          ...(image ? { image } : {}),
        },
        title: t("data.train"),
      });
    } else if (plan !== null) openSample(experimentId, plan, image);
  }
  const selected = !!figure.image;
  const reading = images.some((im) => !!im.values);
  const omitted = figure.leave_out as string[] | undefined;
  return (
    <div className="@container flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {legend}
        {selected && canOpen && (
          <Button className="ml-auto" variant="link" size="small" onClick={() => open()}>
            {training ? t("data.all") : t("sample.all")}
          </Button>
        )}
      </div>
      <ul
        className={`m-0 grid list-none gap-2 p-0 ${selected || reading ? "grid-cols-1" : "grid-cols-2 @min-[32rem]:grid-cols-3 @min-[42rem]:grid-cols-4"}`}
      >
        {images.map((image, i) => {
          const caption = [t(`snapshot.split.${image.split}`), image.note]
            .filter(Boolean)
            .join(" · ");
          const height = selected
            ? "min(54vh,36rem)"
            : reading
              ? "14rem"
              : "clamp(7rem,20cqw,14rem)";
          const src = `/v1/experiments/${experimentId}/images/${image.sha}?width=${selected ? 1280 : 480}`;
          const photo = (
            <span
              className="flex w-full items-center justify-center overflow-hidden rounded bg-backdrop"
              style={{ height }}
            >
              {image.size && image.boxes ? (
                <span
                  style={{ width: `calc(${height} * ${image.size[0] / image.size[1]})` }}
                  className="max-w-full"
                >
                  <BoxedImage
                    image={{ key: image.sha, src, caption, size: image.size, boxes: image.boxes }}
                    comparison={selected}
                  />
                </span>
              ) : (
                <img src={src} loading="lazy" alt={caption} className="size-full object-contain" />
              )}
            </span>
          );
          return (
            <li
              key={image.sha}
              className={`grid min-w-0 content-start gap-1 ${reading ? "border-b border-line pb-2 @min-[32rem]:grid-cols-[minmax(0,35%)_minmax(0,1fr)] @min-[32rem]:gap-3" : ""}`}
            >
              {selected || !canOpen ? (
                photo
              ) : (
                <button
                  type="button"
                  data-sample={image.sha}
                  className="block w-full min-w-0 cursor-zoom-in rounded p-0 hover:outline-2 hover:outline-action focus-visible:outline-2 focus-visible:outline-action"
                  aria-label={t("sample.open", { n: i + 1, caption })}
                  onClick={() => open(image.sha)}
                >
                  {photo}
                </button>
              )}
              <div className="flex min-w-0 flex-col gap-0.5 [overflow-wrap:anywhere]">
                <SampleTruth image={image} />
                <span className={selected ? "text-small" : "text-xs text-muted-foreground"}>
                  {caption}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      {!training && (
        <p className="m-0 border-t border-line pt-1.5 text-small [overflow-wrap:anywhere]">
          {omitted?.length
            ? t("planSamples.leaveOut", { items: omitted.join(t("text.list")) })
            : t("planSamples.leaveOutNone")}
        </p>
      )}
    </div>
  );
}
