// The person's turns (annotation's lib/turns.ts): read from one place on the server (/v1/turns),
// the reception's number every place's, the steward's its experiment's; clearing them clears the
// same.
import type { PendingReply, TurnPlace, Turns } from "@/api/types";

/** The places a clear covers: every one (the reception's), or the experiment's (the steward's). */
export function placesOf(turns: Turns | null, experimentId: string | null): TurnPlace[] {
  const places = turns?.places ?? [];
  return experimentId === null ? places : places.filter((p) => p.experiment_id === experimentId);
}

/** How many wait in those places. */
export function countOf(places: TurnPlace[]): number {
  return places.reduce((n, p) => n + p.count, 0);
}

/** Past failures need inspection. They do not ask the person for a reply. */
export function replyLinks(items: PendingReply[]) {
  return items.filter((item) => item.kind === "proposal" || item.kind === "question");
}
