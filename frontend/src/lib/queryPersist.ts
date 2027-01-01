import { createSyncStoragePersister } from "@tanstack/query-sync-storage-persister";
import type { Query } from "@tanstack/react-query";
import type { PersistedClient } from "@tanstack/react-query-persist-client";
import { isMockMode } from "./mockMode";

/**
 * Where the last known server data is kept between visits. Reading it back on
 * startup is what lets the app paint real content immediately — on a phone at
 * an event the first request can take seconds, or never arrive at all.
 */
export const QUERY_CACHE_KEY = "ankerd_query_cache";

/** Older than this and we'd rather show a loading state than a stale one. A week: people open the app a few
 * days apart, and what is shown is refreshed right behind it. */
export const QUERY_CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

/**
 * Data stays data when refreshing it failed. Without this, one failed refresh without reception marked the profile as
 * "error", errored queries were not saved, and the next reload had nothing but "Kan de server niet bereiken".
 */
export function serializeCache(client: PersistedClient): string {
  const queries = client.clientState.queries.map((query) =>
    query.state.status === "error"
      ? { ...query, state: { ...query.state, status: "success" as const, error: null, fetchFailureCount: 0, fetchFailureReason: null, isInvalidated: true } }
      : query,
  );
  return JSON.stringify({ ...client, clientState: { ...client.clientState, queries } });
}

/** What to save when the cache did not fit: the same without its oldest query, or nothing once none is left. The
 * persister only calls this after a write failed, so it must not look for an error itself. */
export function dropOldestQuery(client: PersistedClient): PersistedClient | undefined {
  const queries = client.clientState.queries.slice(1);
  return queries.length === 0 ? undefined : { ...client, clientState: { ...client.clientState, queries } };
}

export const queryPersister = createSyncStoragePersister({
  serialize: serializeCache,
  storage: typeof window === "undefined" ? undefined : window.localStorage,
  key: QUERY_CACHE_KEY,
  // Writing the whole cache is not free, and mutations can land in bursts.
  throttleTime: 2000,
  // A full cache can outgrow the ~5 MB localStorage budget; dropping the
  // oldest entries beats throwing and persisting nothing at all.
  retry: ({ persistedClient }) => dropOldestQuery(persistedClient),
});

/**
 * Admin screens pull whole tables that no one needs on startup, and the
 * story-seen markers are per-visit bookkeeping — neither is worth the space or
 * the risk of showing something outdated.
 */
export function shouldPersistQuery(query: Query): boolean {
  // Made-up data (mock mode) must never end up in the cache a real session would read back.
  if (isMockMode()) return false;
  if (query.state.data === undefined) return false;
  const key = query.queryKey;
  return !(Array.isArray(key) && (key[0] === "admin" || key[2] === "seen"));
}

/** Drops the cache, so the next person to sign in on this device starts clean. */
export function clearPersistedQueries(): void {
  try {
    window.localStorage.removeItem(QUERY_CACHE_KEY);
  } catch {
    // localStorage unavailable (private mode, blocked site data) — nothing to clear
  }
}
