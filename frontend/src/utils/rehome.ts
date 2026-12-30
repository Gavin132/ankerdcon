import { getRideStatus } from "./rides";
import { findUser } from "./people";
import type { Ride, User } from "../types";

/** Who rides along in a car. Its driver is not among them, also when the list has them under a former name (`users`). */
export function ridersOf(ride: Ride, users: User[] = []): string[] {
  const driver = findUser(users, ride.driver);
  return ride.passengers.filter((p) => p !== ride.driver && (!driver || findUser(users, p)?.id !== driver.id));
}

/** A car with people in it who need another one when it goes. A train or a car to an activity is not moved this way. */
export const needsRehoming = (ride: Ride, users: User[] = []): boolean =>
  !ride.is_public_transport && ride.direction !== "Restaurant" && !!ride.linked_event_id && ridersOf(ride, users).length > 0;

/** The other cars going the same way that day with a seat left, the emptiest first. Mirrors the backend's `remove_ride`. */
export function carsInstead(ride: Ride, rides: Ride[]): Ride[] {
  return rides
    .filter((r) =>
      r.id !== ride.id && !r.is_public_transport && r.direction === ride.direction && r.linked_event_id === ride.linked_event_id &&
      r.seats_left > 0 && !["recent", "past"].includes(getRideStatus(r.departure_time).status))
    .sort((a, b) => b.seats_left - a.seats_left);
}

/** Who could go where: the emptiest car is filled first, so as many as possible stay together. "" is no other car. */
export function suggestCars(ride: Ride, rides: Ride[], users: User[] = []): Record<string, string> {
  const seats = carsInstead(ride, rides).flatMap((r) => Array<string>(r.seats_left).fill(r.id));
  return Object.fromEntries(ridersOf(ride, users).map((name, i) => [name, seats[i] ?? ""]));
}

/** The first car that gets more people than it has seats left. */
export function overfullCar(ride: Ride, rides: Ride[], choice: Record<string, string>): Ride | undefined {
  return carsInstead(ride, rides).find((r) => Object.values(choice).filter((id) => id === r.id).length > r.seats_left);
}
