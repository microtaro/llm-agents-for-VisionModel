// Read one API path; reload() reads it again. A null path reads nothing. The data is kept in
// TanStack Query's cache, keyed by the path's parts, so every part showing the same path
// shares it, and invalidate() reads again everything of an experiment after a worker or a
// decision changed it (annotation's lib/useApi.ts).
import { keepPreviousData, QueryClient, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { api, ApiError } from "@/api/client";

export const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: 0 } },
});

const READ_MS = 30_000;

/** A read of the cache: stopped when the cache drops it (a newer read of the same path) or when
 * it takes longer than READ_MS. */
export function readApi<T>(path: string, signal: AbortSignal, body?: unknown): Promise<T> {
  return api<T>(path, { body, signal: AbortSignal.any([signal, AbortSignal.timeout(READ_MS)]) });
}

export interface Loaded<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
  /** The data is the previous path's, shown while this one loads (keepPreviousData). */
  previous: boolean;
  reload: () => void;
}

/** "/v1/experiments/e1/plan" -> ["v1", "experiments", "e1", "plan"]: an experiment's paths share
 * a head. */
export const keyOf = (path: string) => path.split("/").filter(Boolean);

export function useApi<T>(path: string | null, staleTime: number | "saved" = 0): Loaded<T> {
  const result = useQuery<T, ApiError>({
    queryKey: path === null ? ["none"] : keyOf(path),
    queryFn: async ({ signal }) => {
      // A transient mount can be cancelled in the same turn. Avoid starting
      // an expensive checkpoint read that has no remaining observer.
      await Promise.resolve();
      signal.throwIfAborted();
      return readApi<T>(path!, signal);
    },
    staleTime: staleTime === "saved" ? 300_000 : staleTime,
    // Keep a read of an immutable record through busy ticks. The work-end
    // refresh and explicit invalidation always re-check it.
    meta: { savedResult: staleTime === "saved" },
    enabled: path !== null,
    placeholderData: keepPreviousData,
  });
  const { refetch } = result;
  const reload = useCallback(() => {
    if (path !== null) void refetch();
  }, [refetch, path]);
  return {
    // What failed to read is not there any more (a deleted draft reads as 404).
    data: path === null || result.error ? null : (result.data ?? null),
    error: result.error ?? null,
    loading: result.isLoading,
    previous: result.isPlaceholderData,
    reload,
  };
}

/** What a POST answers without changing anything (a decision's preview), shared like a read:
 * the same path and body are one entry, read again with the experiment's paths (invalidate). */
export function usePosted<T>(path: string | null, body: unknown): Loaded<T> {
  const key = JSON.stringify(body);
  const result = useQuery<T, ApiError>({
    queryKey: path === null ? ["none"] : [...keyOf(path), key],
    queryFn: ({ signal }) => readApi<T>(path!, signal, body),
    enabled: path !== null,
    placeholderData: keepPreviousData,
  });
  const { refetch } = result;
  const reload = useCallback(() => {
    if (path !== null) void refetch();
  }, [refetch, path]);
  return {
    data: path === null || result.error ? null : (result.data ?? null),
    error: result.error ?? null,
    loading: result.isLoading,
    previous: result.isPlaceholderData,
    reload,
  };
}

/** Read again every path of an experiment; or only the paths under a part of it. */
export function invalidate(experimentId: string, ...under: string[]): void {
  void queryClient.invalidateQueries({ queryKey: ["v1", "experiments", experimentId, ...under] });
  if (!under.length) {
    // The person's turns count every experiment's.
    void queryClient.invalidateQueries({ queryKey: ["v1", "turns"] });
  }
}
