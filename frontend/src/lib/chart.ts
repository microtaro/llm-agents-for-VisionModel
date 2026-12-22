
/** One line: its name and color (a --chart-n token, or grey), and its points (y null: none). */
export interface Series {
  name: string;
  color: string;
  dash?: string;
  points: { x: number; y: number | null }[];
}

/** An exponential moving average, debiased so the first points are not pulled toward 0
 * (TensorBoard's smoothing). weight 0 leaves the values as they are. */
export function smooth(values: number[], weight = 0.9): number[] {
  let last = 0;
  return values.map((v, i) => {
    last = weight * last + (1 - weight) * v;
    return last / (1 - weight ** (i + 1));
  });
}

/** A part of the horizontal axis, low to high, in the data's own units. */
export type Range = [number, number];

type Shown = { x: number; y: number };

const shown = (s: Series): Shown[] =>
  s.points.filter((p): p is Shown => p.y != null && Number.isFinite(p.y));

/** A metric's vertical range (0 to 1): around its values with a little room, inside 0 and 1, so
 * values near 1 are told apart (the trial comparison's dots and the watch points share it). */
export function metricRange(ys: number[]): [number, number] {
  return [Math.max(0, Math.min(...ys) - 0.05), Math.min(1, Math.max(...ys) + 0.05)];
}

/** The axes: x over the range (else over every point, and on to until: where the line means to
 * end, so how far it is shows as the room left), y over the points inside it, so a closer look at
 * the end of a falling loss is not flattened by its start. A share stays 0 to 1; a metric is
 * fitted by metricRange. */
export function extent(
  series: Series[],
  percentage: boolean,
  range: Range | null,
  until?: number,
  metric?: boolean,
) {
  const all = series.flatMap(shown);
  const minX = range ? range[0] : Math.min(...all.map((p) => p.x));
  const maxX = range ? range[1] : Math.max(minX + 1, until ?? 0, ...all.map((p) => p.x));
  const ys = all.filter((p) => p.x >= minX && p.x <= maxX).map((p) => p.y);
  if (metric) {
    const [minY, maxY] = metricRange(ys);
    return { minX, maxX, minY, maxY };
  }
  return {
    minX,
    maxX,
    minY: percentage ? 0 : Math.min(0, ...ys),
    maxY: percentage ? 1 : Math.max(0.000001, ...ys) * 1.08,
  };
}

/** The range from a drag between a and b, or null when it holds fewer than two points of every
 * line: there is nothing to look closer at. */
export function zoom(series: Series[], a: number, b: number): Range | null {
  const range: Range = [Math.min(a, b), Math.max(a, b)];
  const inside = (s: Series) => shown(s).filter((p) => p.x >= range[0] && p.x <= range[1]).length;
  return range[1] > range[0] && series.some((s) => inside(s) >= 2) ? range : null;
}

/** Each line's point nearest to x, for the readout under the pointer. */
export function nearest(series: Series[], x: number) {
  return series.flatMap((s) => {
    const points = shown(s);
    if (!points.length) return [];
    const p = points.reduce((best, q) => (Math.abs(q.x - x) < Math.abs(best.x - x) ? q : best));
    return [{ name: s.name, color: s.color, dash: s.dash, x: p.x, y: p.y }];
  });
}

/** About how wide a name is drawn at a font size: a wide (CJK) letter is 1em, others 0.6em. */
export function textWidth(text: string, fontSize: number): number {
  let ems = 0;
  for (const ch of text) ems += ch.charCodeAt(0) > 0x2e7f ? 1 : 0.6;
  return ems * fontSize;
}

/** The widest a turned name is drawn; a longer one ends in "…" (its whole name on hover). */
export const TICK_MAX_WIDTH = 96;


export function categoryTicks(
  categories: string[],
  band: number,
  fontSize: number,
): { turned: boolean; names: (string | null)[]; room: number } {
  if (categories.every((c) => textWidth(c, fontSize) <= band - 4))
    return { turned: false, names: categories, room: 0 };
  // Turned names stand band × sin 45° apart; a line of text needs 1.2 × its size.
  const step = Math.ceil((fontSize * 1.2) / (band * Math.SQRT1_2));
  const names = categories.map((c, i) => (i % step === 0 ? cut(c, fontSize) : null));
  const widest = Math.max(0, ...names.map((n) => (n === null ? 0 : textWidth(n, fontSize))));
  return { turned: true, names, room: Math.ceil(widest * Math.SQRT1_2 + fontSize) };
}

function cut(name: string, fontSize: number): string {
  if (textWidth(name, fontSize) <= TICK_MAX_WIDTH) return name;
  const letters = Array.from(new Intl.Segmenter().segment(name), (g) => g.segment);
  while (letters.length && textWidth(`${letters.join("")}…`, fontSize) > TICK_MAX_WIDTH)
    letters.pop();
  return `${letters.join("")}…`;
}
