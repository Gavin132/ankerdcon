import { ApiError } from "../lib/api/client";
import { usePendingStoryUploadsStore } from "../store/pendingStoryUploads.store";

/** The quiet half of the above, for batches that sum up in one toast at the end:
 * `"queued"` when the failure looked like a lost connection and the photo is now
 * waiting in the queue, `"failed"` for anything else. */
export async function queueIfNetworkFailure(
  eventDayId: string,
  blob: Blob,
  err: unknown | { isOffline: true },
  takenOn?: string | null,
): Promise<"queued" | "failed"> {
  if (!isNetworkFailure(err)) return "failed";
  const queued = await usePendingStoryUploadsStore.getState().add(eventDayId, blob, takenOn);
  return queued ? "queued" : "failed";
}

export function isNetworkFailure(err: unknown | { isOffline: true }): boolean {
  return (
    (err as { isOffline?: boolean })?.isOffline === true ||
    (err instanceof ApiError && (err.status === 0 || err.status === 503 || err.status === 524))
  );
}
