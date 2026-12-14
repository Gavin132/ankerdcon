/** Which "what's new" entry this device has already shown or dismissed. */
const SEEN_KEY = "ankerd-changelog-last-seen";

export function lastSeenChangelog(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function markChangelogSeen(id: string) {
  try {
    localStorage.setItem(SEEN_KEY, id);
  } catch {
    // storage unavailable (private mode): the bar simply shows again
  }
}
