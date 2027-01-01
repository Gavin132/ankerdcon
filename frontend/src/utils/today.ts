import { isOwnName } from "./people";
import { getRideStatus } from "./rides";
import { getNow } from "../store/time.store";
import { daysBetween, toDateKey } from "./date";
import { tripMeals, tripRides, tripTodayKey, type Trip } from "./trips";
import type { HotelRoom, Meal, ParkingSpot, Ride } from "../types";

export interface TodayPlan {
  /** The rides of today you drive or sit in, earliest first. */
  rides: Ride[];
  /** Your ride home, when it leaves on a later day than today: the one thing you need in the rain and cannot see otherwise. */
  rideHome?: Ride;
  /** Where the cars you have been in on this trip are parked. */
  spots: ParkingSpot[];
  room: HotelRoom | undefined;
  /** Today's activities you take part in, earliest first, until three hours after they start. */
  meals: Meal[];
  /** Tomorrow's activities you take part in: read tonight, not at breakfast. */
  tomorrow: Meal[];
}

interface Input {
  rides: Ride[];
  meals: Meal[];
  rooms: HotelRoom[];
  spots: ParkingSpot[];
  /** Every name the signed-in member is stored under. */
  myNames: string[];
}

/** How long after its start an activity stays in the list of today. */
const MEAL_LINGER_MS = 3 * 60 * 60_000;
const longGone = (time: string) => getNow().getTime() - new Date(time.replace(" ", "T")).getTime() > MEAL_LINGER_MS;

/** What you need today on a trip that is under way. Undefined when today is not a day you signed up for. */
export function todayPlan(trip: Trip, { rides, meals, rooms, spots, myNames }: Input): TodayPlan | undefined {
  const todaysKey = tripTodayKey(trip.days);
  const today = trip.days.find((d) => toDateKey(d.date) === todaysKey);
  if (!today || !today.ev.participants.some((p) => isOwnName(myNames, p))) return undefined;
  const aboard = (r: Ride) => [r.driver, ...r.passengers].some((n) => isOwnName(myNames, n));
  const myDrivers = tripRides(rides, meals, trip)
    .filter((r) => r.direction !== "Restaurant" && !r.is_public_transport && aboard(r))
    .map((r) => r.driver.toLowerCase());
  const todays = tripRides(rides, meals, trip, today.ev.id)
    .filter((r) => r.direction !== "Restaurant" && aboard(r) && (r.time_known === false || getRideStatus(r.departure_time).status !== "past"))
    .sort((a, b) => a.departure_time.localeCompare(b.departure_time));
  const rideHome = tripRides(rides, meals, trip)
    .filter((r) => r.direction === "Outbound" && aboard(r) && !todays.some((t) => t.id === r.id) && getRideStatus(r.departure_time).status !== "past")
    .sort((a, b) => a.departure_time.localeCompare(b.departure_time))[0];
  const next = trip.days[trip.days.indexOf(today) + 1];
  const tomorrow = next && daysBetween(todaysKey, toDateKey(next.date)) === 1 ? next.ev.id : null;
  const mine = (m: Meal) => m.participants.some((p) => isOwnName(myNames, p));
  return {
    tomorrow: tomorrow ? tripMeals(meals, trip, tomorrow).filter(mine).sort((a, b) => a.time.localeCompare(b.time)) : [],
    rideHome,
    // A car that left more than two hours ago is no longer "today's ride"; one without a time yet stays.
    rides: todays,
    spots: spots.filter((s) => myDrivers.includes(s.driver.toLowerCase())),
    room: rooms.find((r) => r.occupants.some((o) => isOwnName(myNames, o))),
    meals: tripMeals(meals, trip, today.ev.id)
      .filter((m) => mine(m) && !longGone(m.time))
      .sort((a, b) => a.time.localeCompare(b.time)),
  };
}
