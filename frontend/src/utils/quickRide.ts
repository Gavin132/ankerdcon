import { getNow } from "../store/time.store";
import { toDateKey, toDateTimeLocal } from "./date";
import { dayShort, monthShort } from "./multiDay";
import type { Direction, Ride } from "../types";

/** From this hour on the day is done, so the next ride is tomorrow's. */
export const NIGHT_START_HOUR = 20;
/** From this hour you're presumably winding down and heading back. */
const HEADING_BACK_HOUR = 13;
/** When "morgenochtend" is. */
const MORNING_HOUR = 9;
/** A concert is in the evening: people leave for it in the afternoon and drive home late. */
const AFTERNOON_HOUR = 16;
const EVENING_OVER_HOUR = 21;

export interface QuickRidePlan {
  direction: Direction;
  /** Pre-selected departure, as a `datetime-local` value. */
  departure: string;
  /** Human wording for when, e.g. "nu", "morgenochtend", "vr 25 sep, ochtend". */
  when: string;
}

function leavingFor(day: Date, evening: boolean): Date {
  const d = new Date(day);
  d.setHours(evening ? AFTERNOON_HOUR : MORNING_HOUR, 0, 0, 0);
  return d;
}

/**
 * What the hub's quick-ride tiles should open, from the date and the time of
 * day. `days` are the days of the (possibly multi-day) event.
 *
 * - Before the event starts: a ride *to* the event, the morning it starts —
 *   whatever the time now.
 * - During it: to the event until early afternoon, back after that, and from
 *   20:00 a ride to the event again tomorrow morning — if there is a
 *   tomorrow. After the last day it stays a ride back.
 *
 * With `evening` (a concert) it is the afternoon instead of the morning, and only back from 21:00.
 *
 * Only a *default*: the offer sheet still lets the user flip it.
 */
export function planQuickRide(days: Date[], now: Date = getNow(), evening = false): QuickRidePlan {
  const part = evening ? "middag" : "ochtend";
  const today = toDateKey(now);
  const sorted = days.filter((d) => !isNaN(d.getTime())).sort((a, b) => a.getTime() - b.getTime());
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const first = sorted[0];
  if (first && toDateKey(first) > today) {
    const isTomorrow = toDateKey(first) === toDateKey(tomorrow);
    return {
      direction: "Inbound",
      departure: toDateTimeLocal(leavingFor(first, evening)),
      when: isTomorrow ? `morgen${part}` : `${dayShort(first)} ${first.getDate()} ${monthShort(first)}, ${part}`,
    };
  }

  const hour = now.getHours();
  const hasTomorrow = sorted.some((d) => toDateKey(d) > today);
  if (!evening && hour >= NIGHT_START_HOUR && hasTomorrow) {
    return { direction: "Inbound", departure: toDateTimeLocal(leavingFor(tomorrow, false)), when: "morgenochtend" };
  }

  const asap = new Date(now);
  asap.setMinutes(Math.ceil(asap.getMinutes() / 5) * 5, 0, 0);
  return { direction: hour >= (evening ? EVENING_OVER_HOUR : HEADING_BACK_HOUR) ? "Outbound" : "Inbound", departure: toDateTimeLocal(asap), when: "nu" };
}

/** Whether somebody else drives there or back and has not left yet (the sheet drops a ride an hour after it left). */
export function hasRideToJoin(rides: Ride[], isMine: (name: string) => boolean, now: Date = getNow()): boolean {
  return rides.some((r) => {
    if (r.direction !== "Inbound" && r.direction !== "Outbound") return false;
    const left = new Date(r.departure_time.replace(" ", "T")).getTime();
    return !isMine(r.driver) && now.getTime() - left < 3_600_000;
  });
}
