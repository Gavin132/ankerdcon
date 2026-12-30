import { getNow } from "../store/time.store";
import { toDateKey } from "./date";
import { planQuickRide } from "./quickRide";
import { goesHomeDaily, isTripOver, tripMeals, type Trip, type TripDay } from "./trips";
import type { Direction, Meal, Ride } from "../types";

export interface TransportView {
  direction: Direction;
  dayId: string;
}

/** The trip day a date belongs to. A date outside the trip, or in a gap between
 * its days, picks the next day, else the last. */
export function dayForDateKey(days: TripDay[], key: string): string {
  const exact = days.find((d) => toDateKey(d.date) === key);
  if (exact) return exact.ev.id;
  const next = days.find((d) => toDateKey(d.date) > key);
  return (next ?? days[days.length - 1]).ev.id;
}

/** Whether people travel that way on this day: with a hotel (or one day) there on the first and back on the last, else both ways daily. */
export function isTravelDay(trip: Trip, dayIndex: number, direction: "Inbound" | "Outbound"): boolean {
  return goesHomeDaily(trip) || dayIndex === (direction === "Inbound" ? 0 : trip.days.length - 1);
}

/**
 * What the Vervoer sheet opens on: the same direction and day the Hub's
 * "Rit aanbieden" / "Meerijden" tiles use (see `planQuickRide`), and like those
 * tiles the restaurant leg instead of the way back when the trip has no hotel
 * and a meal still to come needs transport. Only a default; the sheet lets
 * the member pick another direction or day. `myDayIds` are the days they go: someone who only comes on
 * Sunday opens on Sunday.
 */
export function defaultTransportView(trip: Trip, meals: Meal[], now: Date = getNow(), myDayIds: string[] = []): TransportView {
  const lastDay = trip.days[trip.days.length - 1];
  if (toDateKey(now) > toDateKey(lastDay.date)) return { direction: "Outbound", dayId: lastDay.ev.id };

  const plan = planQuickRide(trip.days.map((d) => d.date), now, trip.days[0].ev.event_type === "concert");
  let dayId = dayForDateKey(trip.days, plan.departure.slice(0, 10));
  const mine = trip.days.filter((d) => myDayIds.includes(d.ev.id));
  if (mine.length > 0) {
    // The first of their days from there on, else their last one.
    const from = toDateKey(trip.days.find((d) => d.ev.id === dayId)!.date);
    dayId = (mine.find((d) => toDateKey(d.date) >= from) ?? mine[mine.length - 1]).ev.id;
  }

  if (plan.direction === "Outbound" && !trip.isHotel) {
    const mealStillToCome = tripMeals(meals, trip, dayId).some((m) => {
      const at = new Date(m.time.replace(" ", "T")).getTime();
      return m.transport_needed && !Number.isNaN(at) && at > now.getTime();
    });
    if (mealStillToCome) return { direction: "Restaurant", dayId };
  }
  return { direction: plan.direction, dayId };
}

/**
 * Whether somebody still has to say how they get there (or back) on this day: they go, it is a day everyone travels, and
 * they are in no car that way. With a hotel a car on any day counts: who goes home early is not looking on the last day.
 */
export function needsAWay(trip: Trip, dayId: string, direction: "Inbound" | "Outbound", rides: Ride[], isMe: (name: string) => boolean): boolean {
  if (isTripOver(trip)) return false;
  const daily = goesHomeDaily(trip);
  const index = trip.days.findIndex((d) => d.ev.id === dayId);
  if (!isTravelDay(trip, index, direction)) return false;
  if (!(daily ? trip.days[index]?.ev.participants ?? [] : trip.participants).some(isMe)) return false;
  return !rides.some((r) => r.direction === direction && (!daily || r.linked_event_id === dayId) && [r.driver, ...r.passengers].some(isMe));
}

/** How you travel on a ride of yours, in a few words: "Jij rijdt", "Met Sam" or "Met het ov". A public transport ride
 * is a member's own journey (they are its "driver"), so it is never "Jij rijdt". */
export function rideHow(ride: Pick<Ride, "driver" | "is_public_transport">, isMine: (name: string) => boolean): string {
  if (ride.is_public_transport) return "Met het ov";
  return isMine(ride.driver) ? "Jij rijdt" : `Met ${ride.driver}`;
}
