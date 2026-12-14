import { toDateTimeLocal } from "./date";
import type { Meeting } from "../types";

/** How long a meeting point stays on screen after its time, for whoever is still on the way. */
const LINGER_MS = 30 * 60_000;

/** Today's meeting points that are not over yet, the next one first. */
export function visibleMeetings(meetings: Meeting[], now: Date): Meeting[] {
  const stamp = (d: Date) => toDateTimeLocal(d).replace("T", " ");
  const today = stamp(now).slice(0, 10);
  const oldest = stamp(new Date(now.getTime() - LINGER_MS));
  return meetings
    .filter((m) => m.meet_at.slice(0, 10) === today && m.meet_at.slice(0, 16) >= oldest)
    .sort((a, b) => a.meet_at.localeCompare(b.meet_at));
}
