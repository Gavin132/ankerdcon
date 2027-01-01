import { toDateKey } from "./date";
import { groupPeople } from "./people";
import { defaultRideEnds } from "./rideLocations";
import { goesHomeDaily, type Trip } from "./trips";
import type { CreateRideRequest, User } from "../types";

/** The days (indexes) the driver is signed up for; the whole trip when they are on no day. */
export function driverDays(trip: Trip, driver: string, users: User[]): number[] {
  const identities = groupPeople([driver], users)[0]?.identities;
  const all = trip.days.map((_, i) => i);
  const on = all.filter((i) => (trip.days[i].ev.participants ?? []).some((n) => identities?.has(n.toLowerCase())));
  return on.length > 0 ? on : all;
}

/**
 * The rides that registering a car stands for, times still open. With a hotel: there on the driver's first day and back
 * on their last. Without one they go home every night: there and back on each of their days. `only` keeps one way.
 */
export function carRegistrations(trip: Trip, driver: string, seats: number, users: User[], only?: "Inbound" | "Outbound"): CreateRideRequest[] {
  const hotel = trip.days.find((d) => d.ev.hotel_location)?.ev.hotel_location ?? "";
  const going = driverDays(trip, driver, users);
  const legs = goesHomeDaily(trip)
    ? going.flatMap((i) => [{ direction: "Inbound" as const, day: trip.days[i] }, { direction: "Outbound" as const, day: trip.days[i] }])
    : [{ direction: "Inbound" as const, day: trip.days[going[0]] }, { direction: "Outbound" as const, day: trip.days[going[going.length - 1]] }];
  return legs.filter((leg) => !only || leg.direction === only).map(({ direction, day }) => {
    // Somebody's own first and last day are from and to home, not the hotel: the same ends as the trip's.
    const dayIndex = direction === "Inbound" ? 0 : trip.days.length - 1;
    const ends = defaultRideEnds({ direction, dayIndex, dayCount: trip.days.length, venue: day.ev.location ?? "", hotel, isHotel: trip.isHotel, hasCon: day.ev.has_con !== false });
    return {
      direction,
      vehicle_type: "Car",
      driver,
      // Stands for "sometime that day": last in the list, and not history before the day is over.
      departure_time: `${toDateKey(day.date)}T23:59`,
      time_known: false,
      start_location: ends.start,
      end_location: ends.end || undefined,
      total_seats: seats,
      linked_event_id: day.ev.id,
    };
  });
}
