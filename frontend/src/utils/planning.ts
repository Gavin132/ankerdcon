import type { Ride, User } from "../types";
import { groupPeople, isIn, type Person } from "./people";
import type { Trip } from "./trips";

export type PlanDirection = "Inbound" | "Outbound";

/** Who has to be driven on one day: Heen is whoever arrives that day, Terug whoever leaves that day. */
export interface DayPlan {
  /** Cars (not trains) on that day in that direction. */
  cars: Ride[];
  /** Seats in them, the driver's own included (as `total_seats` is stored). */
  seats: number;
  /** The people who travel this way on this day. */
  travellers: Person[];
  /** Of those, the ones who are in no car (not even as the driver) yet. */
  withoutSeat: Person[];
  /** Seats left over, or minus the number of people short. */
  spare: number;
}

/** Which of the trip's days (indexes) a person is signed up for. One person can be on the days under two names. */
function attendance(trip: Trip, person: Person): boolean[] {
  return trip.days.map((d) => (d.ev.participants ?? []).some((n) => person.names.includes(n)));
}

/** First and last day (index) a person is there; null when they are signed up for none (cannot happen for a trip's people). */
export function stay(trip: Trip, person: Person): { first: number; last: number } | null {
  const flags = attendance(trip, person);
  const first = flags.indexOf(true);
  return first < 0 ? null : { first, last: flags.lastIndexOf(true) };
}

/**
 * What a day needs and has in one direction. Somebody who comes a day late is a traveller of that later day, and
 * somebody who goes home early of the earlier one, which is why this is per day and not per trip.
 */
export function planDay(trip: Trip, rides: Ride[], users: User[], dayIndex: number, direction: PlanDirection): DayPlan {
  const day = trip.days[dayIndex];
  const cars = rides.filter(
    (r) => r.direction === direction && r.vehicle_type === "Car" && r.linked_event_id === day?.ev.id,
  );
  const inCar = new Set(cars.flatMap((r) => [r.driver, ...(r.passengers ?? [])]).map((n) => n.toLowerCase()));
  const travellers = groupPeople(trip.participants, users).filter((person) => {
    const s = stay(trip, person);
    return !!s && (direction === "Inbound" ? s.first : s.last) === dayIndex;
  });
  const withoutSeat = travellers.filter((p) => !isIn(p, inCar));
  const seats = cars.reduce((sum, r) => sum + (r.total_seats ?? 0), 0);
  return { cars, seats, travellers, withoutSeat, spare: seats - travellers.length };
}

const weekday = (trip: Trip, index: number) =>
  trip.days[index].date.toLocaleDateString("nl-NL", { weekday: "long" });

/** "Komt pas zaterdag" / "Gaat zaterdag al weg" for somebody who is not there the whole trip; null otherwise. */
export function stayNote(trip: Trip, person: Person): string | null {
  const s = stay(trip, person);
  if (!s || trip.days.length < 2) return null;
  if (s.first === s.last) return `Alleen ${weekday(trip, s.first)}`;
  const notes: string[] = [];
  if (s.first > 0) notes.push(`komt pas ${weekday(trip, s.first)}`);
  if (s.last < trip.days.length - 1) notes.push(`gaat ${weekday(trip, s.last)} al weg`);
  const text = notes.join(", ");
  return text ? text[0].toUpperCase() + text.slice(1) : null;
}

/** Straight-line distance in kilometres between two places. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
