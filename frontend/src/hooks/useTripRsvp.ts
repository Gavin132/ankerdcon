import { useQueryClient } from "@tanstack/react-query";
import { useCurrentUser, useMyNames, useUsers } from "./useUsers";
import { useLeaveCalendarEventBulk, useRsvpCalendarEventBulk } from "./useCalendar";
import { useRelease } from "./useRelease";
import { getHotelRooms } from "../services/calendar.service";
import { QUERY_KEYS, STALE_TIME } from "../constants";
import { toast, toastUndo } from "../store/toast.store";
import { listNames } from "../utils/format";
import { groupPeople } from "../utils/people";
import type { HotelRoom } from "../types";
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
  const { data: users = [] } = useUsers();
  const release = useRelease();
  const qc = useQueryClient();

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

  /** Whether these days are all they still go to: then nothing of the trip is left, the bed included. */
  const roomsWhenDone = async (trip: Trip, dayIds: string[], isThem: (name: string) => boolean): Promise<{ dayId?: string; rooms: HotelRoom[] }> => {
    const dayId = trip.days.find((d) => d.ev.is_hotel)?.ev.id;
    if (!dayId || trip.days.some((d) => !dayIds.includes(d.ev.id) && d.ev.participants.some(isThem))) return { rooms: [] };
    try {
      return { dayId, rooms: await qc.fetchQuery({ queryKey: QUERY_KEYS.hotelRooms(dayId), queryFn: () => getHotelRooms(dayId), staleTime: STALE_TIME }) };
    } catch {
      return { rooms: [] };
    }
  };

  /** Signs yourself off these days, and what hangs on them when you say so. False when you stay after all. */
  async function signOff(trip: Trip, days: TripDay[], text: string): Promise<boolean> {
    const removed = days.map((d) => ({ id: d.ev.id, names: myNamesOn(d) })).filter((d) => d.names.length > 0);
    const dayIds = removed.map((d) => d.id);
    const { dayId, rooms } = await roomsWhenDone(trip, dayIds, (n) => myNames.includes(n));
    const given = await release.ask("me", { names: myNames, dayIds, rooms, mayTakeCars: true });
    if (given === null) return false;
    for (const d of removed) if (!(await leave(d.id, d.names))) return false;
    // What could not be given up is already said: then do not say it is free.
    if (given !== "nothing" && !(await release.release(given, dayId))) return true;
    // A car that was taken away cannot be put back with everybody in it, so there is no undo that says it does.
    if (!release.canRestore(given)) toast("success", `${text}. Je auto is ook weg.`);
    else toastUndo(given === "nothing" ? text : `${text}. Je plekken zijn vrij.`, () => {
      void (async () => {
        for (const d of removed) if (!(await rsvp(d.id, groupPeople(d.names, users).map((p) => p.name)))) return;
        if (given !== "nothing") await release.restore(given, dayId);
      })();
    });
    return true;
  }

  /** Sign yourself off every day of the trip, under whichever name you're listed. */
  async function leaveTrip(trip: Trip) {
    await signOff(trip, trip.days, `Afgemeld voor ${trip.title}`);
  }

  /** Sign yourself up for one day, or off it when you're already going. Returns true when you joined. */
  async function toggleDay(trip: Trip, day: TripDay): Promise<boolean> {
    if (!me) return false;
    const label = `${dayShort(day.date)} ${day.date.getDate()}`;
    const listed = myNamesOn(day);
    if (listed.length > 0) {
      return !(await signOff(trip, [day], `Afgemeld voor ${label}`));
    }
    if (!(await rsvp(day.ev.id, [me.name]))) return false;
    toastUndo(`Aangemeld voor ${label}`, () => void leave(day.ev.id, [me.name]));
    return true;
  }

  /** The same for anyone, picked in the sheet. Only an admin can take somebody else's car away. */
  async function manageRsvp(trip: Trip, mode: "join" | "leave", names: string[], eventIds: string[]) {
    if (mode === "join") {
      for (const id of eventIds) if (!(await rsvp(id, names))) return;
      return;
    }
    const onlyMe = names.every((n) => myNames.includes(n));
    const shown = groupPeople(names, users).map((p) => p.name);
    const { dayId, rooms } = names.length === 1 || eventIds.length === trip.days.length
      ? await roomsWhenDone(trip, eventIds, (n) => names.includes(n))
      : { dayId: undefined, rooms: [] };
    const given = await release.ask(onlyMe ? "me" : shown, { names, dayIds: eventIds, rooms, mayTakeCars: onlyMe || !!me?.is_admin });
    if (given === null) return;
    // Who was on which day, by the name they have now: an older one cannot be signed up again.
    const were = trip.days.filter((d) => eventIds.includes(d.ev.id))
      .map((d) => ({ id: d.ev.id, names: groupPeople(d.ev.participants.filter((p) => names.includes(p)), users).map((p) => p.name) }))
      .filter((d) => d.names.length > 0);
    for (const id of eventIds) if (!(await leave(id, names))) return;
    if (given !== "nothing" && !(await release.release(given, dayId))) return;
    const text = `${onlyMe ? "Je bent" : `${listNames(shown)} ${shown.length === 1 ? "is" : "zijn"}`} afgemeld${given === "nothing" ? "" : ", en de plekken zijn vrij"}.`;
    if (!release.canRestore(given)) toast("success", text);
    else toastUndo(text, () => {
      void (async () => {
        for (const d of were) if (!(await rsvp(d.id, d.names))) return;
        if (given !== "nothing") await release.restore(given, dayId);
      })();
    });
  }

  return { me, myNames, joinTrip, leaveTrip, toggleDay, manageRsvp };
}
