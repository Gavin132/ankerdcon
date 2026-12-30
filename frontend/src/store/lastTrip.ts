import { getNow } from "./time.store";

/** How long the Event tab goes back to the event you were looking at. After that it opens the one that is up next again. */
const REMEMBER_MS = 60 * 60 * 1000;

let last: { id: string; at: number } | null = null;

/** The event page was open on this trip. Only kept while the app is open: tomorrow you want what is up next. */
export function rememberTrip(id: string) {
  last = { id, at: getNow().getTime() };
}

/** The trip you looked at within the last hour, if any. */
export function recentTrip(): string | null {
  if (!last) return null;
  const age = getNow().getTime() - last.at;
  return age >= 0 && age <= REMEMBER_MS ? last.id : null;
}
