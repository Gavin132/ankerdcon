import { useCurrentUser, useMyNames } from "./useUsers";
import { useLeaveCalendarEventBulk, useRsvpCalendarEventBulk } from "./useCalendar";
import { toastUndo } from "../store/toast.store";
import { dayShort } from "../utils/multiDay";
import type { Trip, TripDay } from "../utils/trips";

/**
 * Signing up for trips, shared by the Agenda and the Event tab: yourself for
 * the whole trip or one day, or anyone for any days via the manage modal.
 * Each day is one request carrying every name at once (see
 * useRsvpCalendarEventBulk) — signing a group up used to fire one request per
 * (day, person) pair, which visibly crawled one name at a time for a big
 * group. Days themselves still go one at a time: each call snapshots the
 * calendar cache for its optimistic update, so parallel calls across days
 * would overwrite each other.
 */
export function useTripRsvp() {
  const { data: me } = useCurrentUser();
  const rsvpMutation = useRsvpCalendarEventBulk();
  const leaveMutation = useLeaveCalendarEventBulk();

  /** Every name the signed-in user can appear under in `participants`. */
  const { myNames } = useMyNames();

  /** Whether it went through. The failure itself is already shown (a read-only account, no reception), so
   * the caller's only job is not to follow it with "Aangemeld" and an Undo. */
  async function rsvp(id: string, userNames: string[]): Promise<boolean> {
    if (userNames.length === 0) return true;
    try {
      await rsvpMutation.mutateAsync({ id, userNames });
      return true;
    } catch {
      return false;
    }
  }

  async function leave(id: string, userNames: string[]): Promise<boolean> {
    if (userNames.length === 0) return true;
    try {
      await leaveMutation.mutateAsync({ id, userNames });
      return true;
    } catch {
      return false;
    }
  }

  const myNamesOn = (day: TripDay) => day.ev.participants.filter((p) => myNames.includes(p));

  /** Sign yourself up for every day of the trip you aren't on yet. */
  async function joinTrip(trip: Trip) {
    if (!me) return;
    const added = trip.days.filter((day) => myNamesOn(day).length === 0);
    for (const d of added) if (!(await rsvp(d.ev.id, [me.name]))) return;
    // One tap signs you up, so a tap "to look" has a way back.
    toastUndo(`Je gaat mee naar ${trip.title}`, () => {
      void (async () => { for (const d of added) await leave(d.ev.id, [me.name]); })();
    });
  }

  /** Sign yourself off every day of the trip, under whichever name you're listed. */
  async function leaveTrip(trip: Trip) {
    const removed = trip.days.map((d) => ({ id: d.ev.id, names: myNamesOn(d) })).filter((d) => d.names.length > 0);
    for (const d of removed) if (!(await leave(d.id, d.names))) return;
    toastUndo(`Afgemeld voor ${trip.title}`, () => {
      void (async () => { for (const d of removed) await rsvp(d.id, d.names); })();
    });
  }

  /** Sign yourself up for one day, or off it when you're already going. Returns true when you joined. */
  async function toggleDay(day: TripDay): Promise<boolean> {
    if (!me) return false;
    const label = `${dayShort(day.date)} ${day.date.getDate()}`;
    const listed = myNamesOn(day);
    if (listed.length > 0) {
      if (!(await leave(day.ev.id, listed))) return true;
      toastUndo(`Afgemeld voor ${label}`, () => void rsvp(day.ev.id, listed));
      return false;
    }
    if (!(await rsvp(day.ev.id, [me.name]))) return false;
    toastUndo(`Aangemeld voor ${label}`, () => void leave(day.ev.id, [me.name]));
    return true;
  }

  async function manageRsvp(mode: "join" | "leave", names: string[], eventIds: string[]) {
    for (const id of eventIds) {
      if (mode === "join") await rsvp(id, names);
      else await leave(id, names);
    }
  }

  return { me, myNames, joinTrip, leaveTrip, toggleDay, manageRsvp };
}
