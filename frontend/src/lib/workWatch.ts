import { type QueryClient, type QueryFilters, useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { ApiError } from "@/api/client";
import type { JobList } from "@/api/types";
import { keyOf, queryClient, readApi } from "@/lib/useApi";

const BUSY_MS = 2000;
const IDLE_MS = 5000;
const JOBS = "/v1/jobs";

/** Whether the line of work changed from idle to busy or back. */
export function turned(before: boolean | null, now: boolean): boolean {
  return before !== null && before !== now;
}

/** Whether anything goes or waits in the line of work. */
export function busy(jobs: JobList | undefined): boolean {
  return Boolean(jobs && jobs.running + jobs.queued > 0);
}

/** How often the line of work is read: often while something goes. */
export function every(jobs: JobList | undefined): number {
  return busy(jobs) ? BUSY_MS : IDLE_MS;
}


export function notAnswering(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 502 && error.status <= 504;
  return (
    error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")
  );
}

// Terminal reads must start after completion, even if a first load has no data yet.
// While work continues the next tick can still reuse a slow request.
export async function refreshAfterWork(client: QueryClient, finished: boolean) {
  const filter: QueryFilters = {
    predicate: (query) =>
      query.queryKey.join("/") !== keyOf(JOBS).join("/") &&
      (finished || !query.meta?.savedResult || query.state.status !== "success"),
  };
  if (finished) await client.cancelQueries({ ...filter, type: "active", fetchStatus: "fetching" });
  await client.invalidateQueries(filter, { cancelRefetch: false });
}

/** The one watch; true while the app does not answer (its last read of the line of work). */
export function useWorkWatch(): boolean {
  const jobs = useQuery<JobList>({
    queryKey: keyOf(JOBS),
    queryFn: ({ signal }) => readApi<JobList>(JOBS, signal),
    refetchInterval: (query) => every(query.state.data),
  });
  const now = busy(jobs.data);
  const before = useRef<boolean | null>(null);
  // Each time the line of work is read (a read that failed changes nothing).
  useEffect(() => {
    if (jobs.dataUpdatedAt === 0) return;
    if (now || turned(before.current, now)) void refreshAfterWork(queryClient, !now);
    before.current = now;
  }, [jobs.dataUpdatedAt, now]);
  return jobs.isError && notAnswering(jobs.error);
}
