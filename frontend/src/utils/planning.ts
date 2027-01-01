import type { Ride, User, TransportAnswer } from "../types";
import { groupPeople, isIn, type Person } from "./people";
import { goesHomeDaily, type Trip } from "./trips";

export type PlanDirection = "Inbound" | "Outbound";

/** Who has to be driven on one day: Heen is whoever arrives that day, Terug whoever leaves that day. */
export interface DayPlan {
  /** Cars (not trains) that drive that way on that day. */
  cars: Ride[];
  /** Cars that are at the event that day: arrived, and not gone home yet. */
  there: number;
  /** Of those, the ones that go home that day. */
  leaving: number;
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
 * When each driver's car comes and goes, as day indexes. The ride says which day, but a driver who arrives later or
 * goes home earlier than that (registering a car puts it on the first and last day) takes the car with them.
 */
function carDays(trip: Trip, rides: Ride[], users: User[]) {
  const people = groupPeople(trip.participants, users);
  const cars = new Map<string, { inbound?: number; outbound?: number; stay: { first: number; last: number } | null }>();
  const dayOf = new Map<Ride, number>();
  for (const ride of rides) {
    const linked = trip.days.findIndex((d) => d.ev.id === ride.linked_event_id);
    if (ride.vehicle_type !== "Car" || linked < 0) continue;
    const name = ride.driver.toLowerCase();
    const person = people.find((p) => p.identities.has(name));
    const s = person ? stay(trip, person) : null;
    const key = person?.name.toLowerCase() ?? name;
    const car = cars.get(key) ?? { stay: s };
    const day = ride.direction === "Inbound" ? Math.max(linked, s?.first ?? 0) : Math.min(linked, s?.last ?? linked);
    dayOf.set(ride, day);
    if (ride.direction === "Inbound") car.inbound = Math.min(day, car.inbound ?? day);
    else car.outbound = Math.max(day, car.outbound ?? day);
    cars.set(key, car);
  }
  const spans = [...cars.values()].map((c) => ({
    from: c.inbound ?? c.stay?.first ?? c.outbound!,
    to: c.outbound ?? c.stay?.last ?? c.inbound!,
  }));
  return { dayOf, spans };
}

/**
 * What a day needs and has in one direction. Somebody who comes a day late is a traveller of that later day, and
 * somebody who goes home early of the earlier one, which is why this is per day and not per trip.
 */
export function planDay(
  trip: Trip, rides: Ride[], users: User[], dayIndex: number, direction: PlanDirection, answers: TransportAnswer[] = [],
): DayPlan {
  const { dayOf, spans } = carDays(trip, rides, users);
  const cars = rides.filter((r) => r.direction === direction && dayOf.get(r) === dayIndex);
  const present = spans.filter((s) => s.from <= dayIndex && dayIndex <= s.to);
  const inCar = new Set(cars.flatMap((r) => [r.driver, ...(r.passengers ?? [])]).map((n) => n.toLowerCase()));
  const daily = goesHomeDaily(trip);
  const travellers = groupPeople(trip.participants, users).filter((person) => {
    // Somebody who arranges it themselves needs no seat, unless they ended up in a car after all.
    if (answers.some((a) => a.direction === direction && a.answer === "self" && person.identities.has(a.user_name.toLowerCase())) && !isIn(person, inCar)) {
      return false;
    }
    // Without a hotel everybody who is there that day travels, both ways.
    if (daily) return attendance(trip, person)[dayIndex];
    const s = stay(trip, person);
    return !!s && (direction === "Inbound" ? s.first : s.last) === dayIndex;
  });
  const withoutSeat = travellers.filter((p) => !isIn(p, inCar));
  const seats = cars.reduce((sum, r) => sum + (r.total_seats ?? 0), 0);
  return {
    cars,
    there: present.length,
    leaving: daily ? present.length : present.filter((s) => s.to === dayIndex).length,
    seats,
    travellers,
    withoutSeat,
    spare: seats - travellers.length,
  };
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
