import { toDateKey } from "./date";
import { groupPeople } from "./people";
import { defaultRideEnds } from "./rideLocations";
import type { Trip } from "./trips";
import type { CreateRideRequest, User } from "../types";

/** The first and last day (index) the driver is signed up for; the whole trip when they are on no day. */
export function driverDays(trip: Trip, driver: string, users: User[]): { first: number; last: number } {
  const identities = groupPeople([driver], users)[0]?.identities;
  const on = trip.days.map((d) => (d.ev.participants ?? []).some((n) => identities?.has(n.toLowerCase())));
  const first = on.indexOf(true);
  return first < 0 ? { first: 0, last: trip.days.length - 1 } : { first, last: on.lastIndexOf(true) };
}

/** The two rides that registering a car stands for: there on the driver's first day, back on their last, times still open. */
export function carRegistrations(trip: Trip, driver: string, seats: number, users: User[]): CreateRideRequest[] {
  const hotel = trip.days.find((d) => d.ev.hotel_location)?.ev.hotel_location ?? "";
  const { first, last } = driverDays(trip, driver, users);
  return (["Inbound", "Outbound"] as const).map((direction) => {
    const day = trip.days[direction === "Inbound" ? first : last];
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
