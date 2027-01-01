import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePendingStoryUploadsStore } from "../store/pendingStoryUploads.store";
import { uploadStoryPhoto } from "../services/stories.service";
import { ApiError } from "../lib/api/client";
import { QUERY_KEYS } from "../constants";
import { toast } from "../store/toast.store";
import { useAuthStore } from "../store/auth.store";
import { isViewerMode } from "../lib/viewerMode";

const RETRY_INTERVAL_MS = 20_000;

/** Only an answer that says the photo itself is wrong (bad request, too big, wrong type, rejected day) is final.
 * A sign-in problem (401, 403), a missing route or any server error says nothing about the photo, so it stays queued. */
export function isFinalRejection(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  // The day was deleted: our own answer, not the "Not Found" of a route that is missing.
  return [400, 413, 415, 422].includes(err.status) || (err.status === 404 && err.message.startsWith("Evenementdag"));
}

let flushing = false;

/**
 * Mount once near the app root. Hydrates whatever was queued before this
 * load, then retries it whenever the connection looks like it might be
 * back — on the browser's `online` event, when the tab becomes visible
 * again, and on a slow poll in between (`navigator.onLine` can lie on a
 * wifi network with no real internet). One attempt at a time; the moment an
 * item still fails for a network reason, the rest are left for the next
 * trigger instead of each burning its own timeout in a row.
 */
export function usePendingStoryUploadsFlusher() {
  const qc = useQueryClient();
  const hydrate = usePendingStoryUploadsStore((s) => s.hydrate);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    async function flush() {
      if (flushing || !navigator.onLine) return;
      // Signed out, or only looking: nothing may be sent, and nothing may be thrown away.
      const { isAuthenticated, currentUser } = useAuthStore.getState();
      if (!isAuthenticated || isViewerMode()) return;
      flushing = true;
      try {
        // A photo is only sent as the person who took it.
        const items = usePendingStoryUploadsStore.getState().items.filter((i) => !i.owner || i.owner === currentUser);
        const sentDays = new Set<string>();
        let droppedCount = 0;

        for (const item of items) {
          try {
            await uploadStoryPhoto(item.eventDayId, item.blob, item.takenOn);
            await usePendingStoryUploadsStore.getState().remove(item.id);
            sentDays.add(item.eventDayId);
          } catch (err) {
            if (!isFinalRejection(err)) break; // no connection, signed out, server trouble: keep it and try again later
            await usePendingStoryUploadsStore.getState().remove(item.id);
            droppedCount += 1;
          }
        }

        if (sentDays.size > 0) {
          sentDays.forEach((id) => qc.invalidateQueries({ queryKey: QUERY_KEYS.storyDay(id) }));
          qc.invalidateQueries({ queryKey: QUERY_KEYS.storySummaries });
          toast("success", sentDays.size === 1 ? "Wachtende foto alsnog verzonden!" : "Wachtende foto's alsnog verzonden!");
        }
        if (droppedCount > 0) {
          toast(
            "error",
            droppedCount === 1
              ? "Een wachtende foto kon niet worden verzonden en is verwijderd."
              : `${droppedCount} wachtende foto's konden niet worden verzonden en zijn verwijderd.`,
          );
        }
      } finally {
        flushing = false;
      }
    }

    flush();
    window.addEventListener("online", flush);
    document.addEventListener("visibilitychange", flush);
    const interval = setInterval(flush, RETRY_INTERVAL_MS);
    return () => {
      window.removeEventListener("online", flush);
      document.removeEventListener("visibilitychange", flush);
      clearInterval(interval);
    };
  }, [qc]);
}
