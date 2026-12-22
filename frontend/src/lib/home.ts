// The left and the right of an experiment (annotation's lib/home.ts): inside an experiment the
// left is its steward, at the library the reception. The right never decides the left.
import type { AgentKey, WorkerPlace } from "@/api/types";
import type { Route } from "@/lib/route";

/** Each worker's place, one worker each (the server's agents.AGENTS): what is a place's worker's
 * is found by the place, never by a worker's name. */
const PLACES: Record<AgentKey, WorkerPlace> = { reception: "library", steward: "experiment" };

/** The workers, in their order on the left. */
export const WORKERS = Object.keys(PLACES) as AgentKey[];

export function placeOfWorker(agent: AgentKey): WorkerPlace | undefined {
  return PLACES[agent];
}

/** The worker of a place: the library's, or an experiment's (the left inside it). */
export function workerAt(place: WorkerPlace): AgentKey {
  return WORKERS.find((key) => PLACES[key] === place) as AgentKey;
}

/** Where talking with a worker is: the reception's at the library, the steward's in its
 * experiment. */
export function homeOf(agent: AgentKey, experimentId: string): Route {
  if (placeOfWorker(agent) === "library") return { screen: "library" };
  return { screen: "experiment", experimentId, tab: null };
}
