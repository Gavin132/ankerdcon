import { groupPeople } from "./people";
import type { Trip } from "./trips";
import type { Ride, User } from "../types";

/**
 * Every car of an event and its seats, the driver's included. A car counts once, however many rides it has, with the most
 * seats it was offered with, and whether or not anybody is in it. Cars to an activity are the same cars, so they are left out.
 */
export function tripCars(trip: Trip, rides: Ride[], users: User[]): { cars: number; seats: number } {
  const theirs = rides.filter((r) => r.vehicle_type === "Car" && !r.is_public_transport && r.direction !== "Restaurant" && trip.eventIds.includes(r.linked_event_id ?? ""));
  const drivers = groupPeople(theirs.map((r) => r.driver), users);
  const seats = drivers.reduce((sum, d) => sum + Math.max(...theirs.filter((r) => d.names.includes(r.driver)).map((r) => r.total_seats)), 0);
  return { cars: drivers.length, seats };
}
