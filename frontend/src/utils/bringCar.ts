import { toDateKey } from "./date";
import { defaultRideEnds } from "./rideLocations";
import type { Trip } from "./trips";
import type { CreateRideRequest } from "../types";

/** The two rides that registering a car stands for: there on the first day, back on the last, times still open. */
export function carRegistrations(trip: Trip, driver: string, seats: number): CreateRideRequest[] {
  const hotel = trip.days.find((d) => d.ev.hotel_location)?.ev.hotel_location ?? "";
  return (["Inbound", "Outbound"] as const).map((direction) => {
    const dayIndex = direction === "Inbound" ? 0 : trip.days.length - 1;
    const day = trip.days[dayIndex];
    const ends = defaultRideEnds({ direction, dayIndex, dayCount: trip.days.length, venue: day.ev.location ?? "", hotel, isHotel: trip.isHotel });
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
