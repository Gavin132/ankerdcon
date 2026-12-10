import type { QueryClient } from "@tanstack/react-query";
import { QUERY_KEYS } from "../constants";
import type { StoryPhoto } from "../types";

/**
 * Takes a photo out of the saved photo lists of a day, and returns the lists as they were.
 *
 * The key of a day is also the start of the key of its "seen" mark, which is no list. Filtering that one threw, so the
 * delete was never sent: it failed after any story had been closed, and worked right after a reload.
 */
export function removeStoryPhoto(qc: QueryClient, eventDayId: string, photoId: string) {
  const queryKey = QUERY_KEYS.storyDay(eventDayId);
  const previous = qc.getQueriesData<unknown>({ queryKey }).filter(([, data]) => Array.isArray(data));
  qc.setQueriesData<unknown>({ queryKey }, (old: unknown) =>
    Array.isArray(old) ? (old as StoryPhoto[]).filter((p) => p.id !== photoId) : old,
  );
  return previous;
}
