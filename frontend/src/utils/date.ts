import { getNow } from "../store/time.store";

/**
 * Parse a date string in YYYY-MM-DD or DD-MM-YYYY format.
 * Returns null for invalid or empty values.
 */
export function parseEventDate(str: string): Date | null {
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const d = new Date(str + "T00:00:00");
    // 2026-02-31 would quietly become 3 March; a date that does not exist is none.
    return isNaN(d.getTime()) || toDateKey(d) !== str ? null : d;
  }
  const m = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const d = new Date(+m[3], +m[2] - 1, +m[1]);
    return isNaN(d.getTime()) || d.getDate() !== +m[1] || d.getMonth() !== +m[2] - 1 ? null : d;
  }
  return null;
}

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function todayKey(): string {
  return toDateKey(getNow());
}

/** True when a "YYYY-MM-DD HH:MM" (or ISO) value falls on a day before today, by the app's clock. */
export function isBeforeToday(value: string): boolean {
  const day = value.trim().split(/[ T]/)[0];
  return !!day && day < todayKey();
}

/** Whole days from `fromKey` to `toKey` (both YYYY-MM-DD), positive when
 * `toKey` is later. */
export function daysBetween(fromKey: string, toKey: string): number {
  const from = new Date(fromKey + "T00:00:00").getTime();
  const to = new Date(toKey + "T00:00:00").getTime();
  return Math.round((to - from) / 86400000);
}

/** "2026-09-25 09:00" or "2026-09-25T09:00" → ["2026-09-25", "09:00"]. */
export function splitDateTime(value: string): [string, string] {
  const [date = "", time = ""] = value.trim().split(/[ T]/);
  return [date, time.slice(0, 5)];
}

/** A way home at 01:30 belongs to the evening before: people pick the day they were there. From five on it is that morning. */
export const isAfterMidnight = (time: string): boolean => /^0[0-4]:/.test(time);

/** "yyyy-mm-ddTHH:mm", the value shape a datetime-local input (or a split date+time pair) needs. */
export function toDateTimeLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}


/** What is still coming first, in the order it happens; what is over after it, the latest first. */
export function nextFirst<T>(items: T[], timeOf: (item: T) => string): T[] {
  const today = todayKey();
  const at = (item: T) => timeOf(item).replace(" ", "T");
  const ahead = items.filter((i) => at(i).slice(0, 10) >= today).sort((a, b) => at(a).localeCompare(at(b)));
  const past = items.filter((i) => at(i).slice(0, 10) < today).sort((a, b) => at(b).localeCompare(at(a)));
  return [...ahead, ...past];
}
