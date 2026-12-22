import type { ImageResult } from "./imageChanges";
import { selectedPoints, type Frame, type Track } from "./workspace";

export function cropBox(size: [number, number], track?: Track) {
  const [w, h] = size;
  if (!track) return [0, 0, w, h];
  const [l, t, r, b] = track.box;
  const span = Math.min(Math.max(w, h), Math.max(64, Math.max(r - l, b - t) * 2.25));
  const width = Math.min(w, span),
    height = Math.min(h, span);
  return [
    Math.max(0, Math.min(w - width, (l + r - width) / 2)),
    Math.max(0, Math.min(h - height, (t + b - height) / 2)),
    width,
    height,
  ];
}

/** Arbitrary pairs have two independent final outputs. Only a recorded
 * checkpoint of the selected trial belongs on its time axis. */
export function frameSeries(frames: Frame[], compare: boolean, chosen?: number[]) {
  const timeline = !compare && frames.length > 1 && frames.some((f) => f.step != null);
  const points = timeline
    ? selectedPoints(frames.length, chosen)
    : frames.flatMap((f, i) => (f.kind === "step" ? [] : [i]));
  return { timeline, points, errors: points.map((i) => frames[i].result.errors) };
}

/** Count only the evaluator's marks on the displayed frames. Missing marks
 * and partial overlays do not establish a zero count. */
export function frameCounts(frames: Frame[]) {
  if (!frames.length) return;
  const counts = { hit: [] as number[], wrong: [] as number[], missed: [] as number[] };
  for (const { result } of frames) {
    const boxes = result.boxes;
    if (!boxes || boxes.some((b) => !b.mark)) return;
    const hit = boxes.filter((b) => b.mark === "hit").length;
    const missed = boxes.filter((b) => b.mark === "missed").length;
    const wrong = boxes.filter((b) => b.mark === "wrong").length;
    if (wrong + missed !== result.errors || hit !== boxes.filter((b) => b.mark === "found").length)
      return;
    counts.hit.push(hit);
    counts.missed.push(missed);
    counts.wrong.push(wrong);
  }
  return counts;
}

/** A crop of a detected candidate hides overlapping detections. A track of
 * a ground-truth object can match different predictions at each step. */
export function frameMarks(result: ImageResult, photo: boolean, zoom: boolean, track?: Track) {
  return (result.boxes ?? []).filter((b) => {
    if (photo) return !track && b.kind === "true";
    if (zoom && track && !track.truth) return b.candidate === track.candidate;
    return b.kind === "predicted" || b.mark === "missed";
  });
}

export function plotFrames(frames: Frame[], track?: Track) {
  const probability = frames.every((f) => f.result.true_score != null);
  const values = track
    ? track.scores
    : frames.map((f) => (probability ? f.result.true_score! : f.result.errors));
  const max = track || probability ? 1 : Math.max(1, ...values.map((p) => p ?? 0));
  const points = frames.map((frame, i) => ({
    frame,
    connects: frame.step != null && frames[i - 1]?.step != null && frames[i - 1].step! < frame.step,
    value: values[i],
    y: values[i] == null ? null : 81 - (58 * values[i]!) / max,
    x: ((i + 0.5) * 100) / frames.length,
  }));
  // Each slot is one recorded output. Reference trials and the final
  // evaluation are independent points unless also a recorded checkpoint.
  return { points, max, probability };
}

export function candidateIndex(tracks: Track[], key: string) {
  return tracks.findIndex((t) => t.candidate === key) + 1;
}
