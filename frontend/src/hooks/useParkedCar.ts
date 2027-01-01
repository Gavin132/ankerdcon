import { useCalendar } from "./useCalendar";
import { useParkingSpots } from "./useParking";
import { useRides } from "./useRides";
import { getNow } from "../store/time.store";
import { parkedSpotOf } from "../utils/parkedCar";
import { tripIdOf } from "../utils/trips";
import type { ParkingSpot, Ride } from "../types";

/** Where the car of this ride's driver is parked on the ride's trip, if somebody saved it and it has not left again. */
export function useParkedCar(ride: Ride): ParkingSpot | undefined {
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const linked = ride.linked_event_id ? events.find((e) => e.id === ride.linked_event_id) : undefined;
  const { data: spots = [] } = useParkingSpots(linked ? tripIdOf(linked) : undefined);
  if (ride.is_public_transport || ride.direction === "Restaurant") return undefined;
  // Only the ride home of this trip: a car for a later event says nothing about where it stands now.
  const tripDays = new Set(linked ? events.filter((e) => tripIdOf(e) === tripIdOf(linked)).map((e) => e.id) : []);
  return parkedSpotOf(spots, rides.filter((r) => !!r.linked_event_id && tripDays.has(r.linked_event_id)), ride.driver, getNow().getTime());
}
