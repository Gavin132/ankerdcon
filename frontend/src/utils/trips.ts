import type { CalendarEvent, HotelRoom, Meal, Ride, User, TransportAnswer } from "../types";
import { getNow } from "../store/time.store";
import { groupPeople, isIn, type Person } from "./people";
import { daysBetween, parseEventDate, toDateKey, todayKey, isAfterMidnight } from "./date";
import { formatDateRange, groupCalendarEntries } from "./multiDay";
import { isMealItem } from "./mealCategory";

/**
 * A trip is the unit the Event tab is built around: every day of one
 * multi-day event (days sharing a `multi_day_id`), or a single standalone
 * event day. It is deliberately NOT `event_group_id` — that's only a series
 * label (e.g. every HDCC edition), and those editions stay separate trips.
 */
export interface TripDay {
  ev: CalendarEvent;
  date: Date;
}

export interface Trip {
  /** `multi_day_id` for a multi-day event, otherwise the single event's id. */
  id: string;
  /** Days in chronological order — always at least one. */
  days: TripDay[];
  eventIds: string[];
  /** The event's own name (first day), not the shared series label. */
  title: string;
  dateRange: string;
  location: string;
  /** Where `location` is, as the backend resolved it when the event was saved (from the
   * address or the Maps link). Null when it could not be placed. */
  locationCoords: { latitude: number; longitude: number } | null;
  isHotel: boolean;
  hasCon: boolean;
  /** Everyone signed up for at least one day of the trip. */
  participants: string[];
}

export type TripTabId = "overview" | "transport" | "food" | "rooms" | "cosplay" | "photos";

export const TRIP_TABS: { id: TripTabId; label: string }[] = [
  { id: "overview",  label: "Overzicht" },
  { id: "transport", label: "Vervoer" },
  { id: "food",      label: "Eten" },
  { id: "rooms",     label: "Hotel" },
  { id: "cosplay",   label: "Cosplay" },
  { id: "photos",    label: "Foto's" },
];

export function isTripTabId(value: string | undefined): value is TripTabId {
  return TRIP_TABS.some((t) => t.id === value);
}

/** Tabs that make sense for this trip — no rooms without a hotel, no cosplay without a con day. */
export function visibleTripTabs(trip: Trip): { id: TripTabId; label: string }[] {
  return TRIP_TABS.filter((t) => {
    if (t.id === "rooms") return trip.isHotel;
    if (t.id === "cosplay") return trip.hasCon;
    return true;
  });
}

export function tripIdOf(ev: CalendarEvent): string {
  return ev.multi_day_id || ev.id;
}

function locationCoordsOf(days: TripDay[]): Trip["locationCoords"] {
  const day = days.find((d) => d.ev.location_lat != null && d.ev.location_lng != null);
  return day ? { latitude: day.ev.location_lat as number, longitude: day.ev.location_lng as number } : null;
}

function tripFromDays(id: string, days: TripDay[]): Trip {
  return {
    id,
    days,
    eventIds: days.map((d) => d.ev.id),
    title: days[0].ev.event_name,
    dateRange: formatDateRange(days.map((d) => d.date)),
    location: days.find((d) => d.ev.location)?.ev.location ?? "",
    locationCoords: locationCoordsOf(days),
    isHotel: days.some((d) => d.ev.is_hotel),
    // A concert has no cosplay: no tile, tab or search action for it, whatever the day's has_con says.
    hasCon: !days.some((d) => d.ev.event_type === "concert") && days.some((d) => d.ev.has_con !== false),
    participants: [...new Set(days.flatMap((d) => d.ev.participants ?? []))],
  };
}

export interface TripOutlier {
  name: string;
  /** Days (in trip order) this person is signed up for. */
  days: TripDay[];
  kind: "leaves-early" | "arrives-late" | "some-days";
}

/**
 * People who aren't signed up for every day of a multi-day trip — they arrive
 * late or go home early. Single-day trips have no outliers by definition.
 */
export function tripOutliers(trip: Trip, users: User[] = []): TripOutlier[] {
  if (trip.days.length < 2) return [];
  return tripPeople(trip, users).flatMap((person) => {
    // Any of the names they are signed up under counts for a day: one person is on Friday as "Sam", on Saturday as
    // their old name, and is there both days.
    const flags = trip.days.map((d) => (d.ev.participants ?? []).some((n) => person.names.includes(n)));
    const days = trip.days.filter((_, i) => flags[i]);
    if (days.length === trip.days.length) return [];
    const first = flags.indexOf(true);
    const last = flags.lastIndexOf(true);
    const contiguous = flags.slice(first, last + 1).every(Boolean);
    const kind: TripOutlier["kind"] = !contiguous ? "some-days" : first === 0 ? "leaves-early" : last === flags.length - 1 ? "arrives-late" : "some-days";
    return [{ name: person.name, days, kind }];
  });
}

export function buildTrip(events: CalendarEvent[], tripId: string): Trip | null {
  const dayEvents = events.filter((e) => e.multi_day_id === tripId);
  const members = dayEvents.length > 0 ? dayEvents : events.filter((e) => e.id === tripId && !e.multi_day_id);
  const days = members
    .map((ev) => ({ ev, date: parseEventDate(ev.date) }))
    .filter((d): d is TripDay => d.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  if (days.length === 0) return null;
  return tripFromDays(tripId, days);
}

/** Every trip in the calendar, oldest first. */
export function buildTrips(events: CalendarEvent[]): Trip[] {
  const entries = events
    .map((ev) => ({ ev, date: parseEventDate(ev.date) }))
    .filter((x): x is TripDay => x.date !== null)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  return groupCalendarEntries(entries).map((item) =>
    item.type === "single" ? tripFromDays(tripIdOf(item.ev), [{ ev: item.ev, date: item.date }]) : tripFromDays(item.multiDayId, item.events),
  );
}

/**
 * The people on a trip, each once. `trip.participants` holds the names people are signed up under, so a member
 * who was renamed and is on one day under the old name and another under the new one is in it twice; this is
 * that list as people (see utils/people.ts). Pass the members, or every name is taken as a person of its own.
 */
export function tripPeople(trip: Trip, users: User[] = []): Person[] {
  return groupPeople(trip.participants, users);
}

/** The event image of a trip: the first day that has one. */
export function tripImage(trip: Trip): string | null {
  return trip.days.map((d) => d.ev.image_url).find(Boolean) ?? null;
}

/**
 * The trip a cosplay belongs to, for opening it from search: the first of the events it is linked to whose trip has a
 * Cosplay sheet. Null when it has none (a concert has no cosplay, so its rows lead nowhere).
 */
export function cosplayTripId(events: CalendarEvent[], linkedEventIds: string[]): string | null {
  for (const id of linkedEventIds) {
    const tripId = tripIdForEvent(events, id);
    if (tripId && buildTrip(events, tripId)?.hasCon) return tripId;
  }
  return null;
}

/** The trip a given event day belongs to, or null when the event doesn't exist. */
export function tripIdForEvent(events: CalendarEvent[], eventId: string): string | null {
  const ev = events.find((e) => e.id === eventId);
  return ev ? tripIdOf(ev) : null;
}

/**
 * The trip the Event tab opens on: the nearest one that hasn't fully ended
 * yet (so a trip already underway stays the current one), or else the most
 * recent past trip. Null when there are no events at all.
 */
export function currentTripId(events: CalendarEvent[], myNames: string[] = []): string | null {
  const today = todayKey();
  const entries = events
    .map((ev) => ({ ev, date: parseEventDate(ev.date) }))
    .filter((x): x is TripDay => x.date !== null);
  const items = groupCalendarEntries(entries);
  if (items.length === 0) return null;

  const lastDayKey = (item: (typeof items)[number]) =>
    toDateKey(item.type === "single" ? item.date : item.events[item.events.length - 1].date);

  const ahead = items.filter((item) => lastDayKey(item) >= tripTodayKey(item.type === "single" ? [item] : item.events));
  const mine = (item: (typeof items)[number]) =>
    (item.type === "single" ? [item] : item.events).some(({ ev }) => (ev.participants ?? []).some((p) => myNames.includes(p)));
  const firstKey = (item: (typeof items)[number]) => toDateKey(item.type === "single" ? item.date : item.events[0].date);
  // Under way comes first; else the next one you are signed up for, so a borrel you skip does not hide your con.
  const upcoming = ahead.find((item) => firstKey(item) <= today) ?? ahead.find(mine) ?? ahead[0];
  const chosen = upcoming ?? items[items.length - 1];
  return chosen.type === "single" ? tripIdOf(chosen.ev) : chosen.multiDayId;
}

/**
 * Today, as the people on this trip count it: the night after its last day still belongs to that day, until five. At half
 * past midnight somebody still has to get home.
 */
export function tripTodayKey(days: { date: Date }[]): string {
  const now = getNow();
  const today = toDateKey(now);
  if (now.getHours() >= 5 || days.some((d) => toDateKey(d.date) >= today)) return today;
  const evening = toDateKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  return days.some((d) => toDateKey(d.date) === evening) ? evening : today;
}

/** True once the trip's last day is in the past. */
export function isTripOver(trip: Trip): boolean {
  return toDateKey(trip.days[trip.days.length - 1].date) < tripTodayKey(trip.days);
}

/** How long after its last day a trip still gets its photos and costs on the Hub. */
const JUST_OVER_DAYS = 14;

/** The last trip you were on, for the two weeks after it. */
export function justOver(events: CalendarEvent[], myNames: string[]): Trip | undefined {
  const lastDay = (t: Trip) => toDateKey(t.days[t.days.length - 1].date);
  return buildTrips(events)
    .filter((t) => isTripOver(t) && daysBetween(lastDay(t), todayKey()) <= JUST_OVER_DAYS && t.participants.some((p) => myNames.includes(p)))
    .sort((a, b) => lastDay(b).localeCompare(lastDay(a)))[0];
}

export type TripPhase = "upcoming" | "live" | "past";

/** Whether the trip is still ahead, underway today, or over. */
export function tripPhase(trip: Trip): TripPhase {
  const today = tripTodayKey(trip.days);
  if (toDateKey(trip.days[trip.days.length - 1].date) < today) return "past";
  return toDateKey(trip.days[0].date) <= today ? "live" : "upcoming";
}

/** Whole days from today until the trip's first day: 0 once it has started. */
export function daysUntil(trip: Trip): number {
  const first = new Date(`${toDateKey(trip.days[0].date)}T00:00:00`).getTime();
  const today = new Date(`${todayKey()}T00:00:00`).getTime();
  return Math.max(0, Math.round((first - today) / 86_400_000));
}

/** "nu bezig", "morgen", "over 20 dagen" or "geweest". */
export function tripWhen(trip: Trip): string {
  if (isTripOver(trip)) return "geweest";
  const days = daysUntil(trip);
  return days === 0 ? "nu bezig" : days === 1 ? "morgen" : `over ${days} dagen`;
}

/**
 * The day a photo added right now lands in — never restricted by date: today's
 * day when the trip is on, otherwise the closest one (before the trip starts
 * that's the first day, after it ends the last day, and in a gap between days
 * the most recent one).
 */
export function tripUploadDay(trip: Trip): TripDay {
  const today = todayKey();
  const exact = trip.days.find(({ date }) => toDateKey(date) === today);
  if (exact) return exact;
  const past = trip.days.filter(({ date }) => toDateKey(date) < today);
  return past.length > 0 ? past[past.length - 1] : trip.days[0];
}

type SharedInfoKey =
  | "description" | "location" | "website" | "ticket_url" | "ticket_sale_start" | "ticket_types"
  | "locker_info" | "parking_info" | "special_instructions" | "what_to_bring" | "hotel_location" | "hotel_info" | "hotel_booking_name";

const SHARED_INFO_KEYS: SharedInfoKey[] = [
  "description", "location", "website", "ticket_url", "ticket_sale_start", "ticket_types",
  "locker_info", "parking_info", "special_instructions", "what_to_bring", "hotel_location", "hotel_info", "hotel_booking_name",
];

/**
 * The first day of the trip with every shared field (description, tickets,
 * practical info, hotel) filled in from whichever day has it — admins often
 * only fill these in on one day of a multi-day event.
 */
export function tripInfo(trip: Trip): CalendarEvent {
  const info: CalendarEvent = { ...trip.days[0].ev };
  for (const key of SHARED_INFO_KEYS) {
    const filled = trip.days.map((d) => d.ev[key]).find((v) => v != null && v !== "" && !(Array.isArray(v) && v.length === 0));
    if (filled !== undefined) Object.assign(info, { [key]: filled });
  }
  return info;
}

/** The day to show when none is picked: today if it's part of the trip, else the first day still ahead, else the first day. */
export function defaultTripDayId(trip: Trip): string {
  const today = tripTodayKey(trip.days);
  const todayDay = trip.days.find((d) => toDateKey(d.date) === today);
  if (todayDay) return todayDay.ev.id;
  const ahead = trip.days.find((d) => toDateKey(d.date) > today);
  return (ahead ?? trip.days[0]).ev.id;
}

/**
 * The day of the same trip a time falls on, so an activity on Saturday is not kept under Friday. What is after midnight
 * belongs to the evening before when `night` is set (a way home, a party). Undefined when the trip has no such day.
 */
export function dayOfTime(events: CalendarEvent[], linkedId: string | undefined, dateTime: string, night = false): string | undefined {
  const linked = events.find((e) => e.id === linkedId);
  const trip = linked && buildTrip(events, tripIdOf(linked));
  if (!trip) return undefined;
  const on = (key: string) => trip.days.find((d) => toDateKey(d.date) === key)?.ev.id;
  if (night && isAfterMidnight(dateTime.slice(11))) {
    const before = new Date(`${dateTime.slice(0, 10)}T12:00:00`);
    before.setDate(before.getDate() - 1);
    const evening = Number.isNaN(before.getTime()) ? undefined : on(toDateKey(before));
    if (evening) return evening;
  }
  return on(dateTime.slice(0, 10));
}

/** Meals linked to any day of the trip (or only `dayId`, when given). */
export function tripMeals(meals: Meal[], trip: Trip, dayId?: string | null): Meal[] {
  const ids = new Set(dayId ? [dayId] : trip.eventIds);
  return meals.filter((m) => !!m.linked_event_id && ids.has(m.linked_event_id));
}

/**
 * Rides for the trip. Heen/Terug rides link to an event day directly;
 * restaurant rides link to a meal, which links to the day.
 */
export function tripRides(rides: Ride[], meals: Meal[], trip: Trip, dayId?: string | null): Ride[] {
  const ids = new Set(dayId ? [dayId] : trip.eventIds);
  const mealDay = new Map(meals.map((m) => [m.id, m.linked_event_id]));
  return rides.filter((r) => {
    if (r.linked_event_id && ids.has(r.linked_event_id)) return true;
    const viaMeal = r.linked_meal_id ? mealDay.get(r.linked_meal_id) : undefined;
    return !!viaMeal && ids.has(viaMeal);
  });
}

/** No hotel on a trip of several days: everybody drives home every night, so each day needs its own ride there and back. */
export function goesHomeDaily(trip: Trip): boolean {
  return !trip.isHotel && trip.days.length > 1;
}

export interface TripGaps {
  /** People signed up for the trip without an inbound and/or outbound ride, and the days that is about. */
  transport: { name: string; items: ("Heen" | "Terug")[]; dayIds: string[] }[];
  /** People signed up for the trip who aren't on any of its meals (only when it has meals). */
  food: string[];
}

/**
 * Who is still missing transport or food for this trip. Names compare case-insensitively, and a member counts
 * under every name they go by: signed up as "Sam" but on the ride as their old name is on the ride.
 */
export function tripGaps(
  trip: Trip, rides: Ride[], meals: Meal[], users: User[] = [], answers: TransportAnswer[] = [],
): TripGaps {
  // "Ik regel het zelf" is a way there too: nobody has to find that person a ride.
  const ownWay = (person: Person, direction: Ride["direction"]) =>
    answers.some((a) => a.direction === direction && a.answer === "self" && person.identities.has(a.user_name.toLowerCase()));
  const thisTripRides = tripRides(rides, meals, trip);
  const onRide = (direction: Ride["direction"], dayId?: string) =>
    new Set(
      thisTripRides
        .filter((r) => r.direction === direction && (!dayId || r.linked_event_id === dayId))
        .flatMap((r) => [r.driver, ...(r.passengers ?? [])])
        .filter(Boolean)
        .map((n) => n.toLowerCase()),
    );
  const daily = goesHomeDaily(trip);
  /** The days somebody has no ride that way: with a hotel only the first (Heen) or last (Terug) day of the trip counts. */
  const missingDays = (person: Person, direction: "Inbound" | "Outbound"): string[] => {
    if (ownWay(person, direction)) return [];
    if (!daily) {
      const edge = trip.days[direction === "Inbound" ? 0 : trip.days.length - 1];
      return isIn(person, onRide(direction)) ? [] : [edge.ev.id];
    }
    return trip.days
      .filter((d) => isIn(person, new Set((d.ev.participants ?? []).map((n) => n.toLowerCase()))))
      .filter((d) => !isIn(person, onRide(direction, d.ev.id)))
      .map((d) => d.ev.id);
  };

  // Only meals count here: being at the bowling alley or in the group photo is not having dinner.
  const thisTripMeals = tripMeals(meals, trip).filter(isMealItem);
  const eating = new Set(thisTripMeals.flatMap((m) => m.participants ?? []).map((n) => n.toLowerCase()));

  const people = tripPeople(trip, users);
  const transport = people
    .map((person) => {
      const heen = missingDays(person, "Inbound");
      const terug = missingDays(person, "Outbound");
      const items: ("Heen" | "Terug")[] = [];
      if (heen.length > 0) items.push("Heen");
      if (terug.length > 0) items.push("Terug");
      return { name: person.name, items, dayIds: [...new Set([...heen, ...terug])] };
    })
    .filter((g) => g.items.length > 0);

  const food = thisTripMeals.length > 0 ? people.filter((person) => !isIn(person, eating)).map((person) => person.name) : [];

  return { transport, food };
}

/** Who needs a bed: there two days in a row. Somebody who only comes over for a day sleeps at home. */
function staysOver(trip: Trip, person: Person): boolean {
  if (trip.days.length < 2) return true;
  const there = trip.days.map((d) => isIn(person, new Set((d.ev.participants ?? []).map((n) => n.toLowerCase()))));
  return there.some((on, i) => on && there[i + 1]);
}

/** People who sleep over on a hotel trip and aren't in any of its rooms yet. Names compare case-insensitively. */
export function tripRoomGaps(trip: Trip, rooms: HotelRoom[], users: User[] = []): string[] {
  if (!trip.isHotel) return [];
  const assigned = new Set(rooms.flatMap((r) => r.occupants).map((n) => n.toLowerCase()));
  return tripPeople(trip, users)
    .filter((person) => !isIn(person, assigned) && staysOver(trip, person))
    .map((person) => person.name);
}

/**
 * The numbers on top of the Hotel sheet: rooms, their beds (when every room says how many it has) and how many of the
 * people on the trip are in a room. People, not stored names: someone signed up under two names counts once.
 */
export function tripRoomSummary(trip: Trip, rooms: HotelRoom[], users: User[] = []) {
  const inARoom = new Set(rooms.flatMap((r) => r.occupants).map((n) => n.toLowerCase()));
  const assigned = tripPeople(trip, users).filter((person) => isIn(person, inARoom)).length;
  const people = assigned + tripRoomGaps(trip, rooms, users).length;
  const seats = rooms.length > 0 && rooms.every((r) => r.capacity != null) ? rooms.reduce((sum, r) => sum + (r.capacity ?? 0), 0) : null;
  return { rooms: rooms.length, seats, people, assigned };
}

/** "20 bedden voor 24 slapers", and how many short that is. Null without rooms or sleepers; rooms that do not say how
 *  many beds they have are named, and then nothing is known to be short. */
export function bedsLine(trip: Trip, rooms: HotelRoom[], users: User[] = []): { text: string; short: number } | null {
  const { people } = tripRoomSummary(trip, rooms, users);
  if (rooms.length === 0 || people === 0) return null;
  const beds = rooms.reduce((sum, r) => sum + (r.capacity ?? 0), 0);
  const unknown = rooms.filter((r) => r.capacity == null).length;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const text = `${count(beds, "bed", "bedden")} voor ${count(people, "slaper", "slapers")}`;
  if (unknown > 0) return { text: `${text}, ${count(unknown, "kamer", "kamers")} zonder aantal bedden`, short: 0 };
  return { text, short: Math.max(0, people - beds) };
}

/** The nights of the stay as a range, "di 17 – do 19 nov": the hotel days, or the whole trip when none is marked. */
export function stayRange(trip: Trip): string {
  const stay = trip.days.filter((d) => d.ev.is_hotel);
  return formatDateRange((stay.length > 0 ? stay : trip.days).map((d) => d.date));
}
