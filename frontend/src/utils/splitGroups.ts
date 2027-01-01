import type { HotelRoom, Ride } from "../types";
import type { Trip } from "./trips";

export interface SplitGroup {
  label: string;
  names: string[];
}

/**
 * The groups a cost is usually shared by: just you (to start from nobody), your car, your room, everybody on the event.
 * A group that is no more than yourself, or the same people as one before it, is left out.
 */
export function splitGroups({ me, myNames, trip, tripNames, rides, rooms, resolve }: {
  me: string;
  myNames: string[];
  trip: Trip | null;
  tripNames: string[];
  rides: Ride[];
  rooms: HotelRoom[];
  /** Stored names → current names, each person once. */
  resolve: (names: string[]) => string[];
}): SplitGroup[] {
  const mine = (names: string[]) => names.some((n) => myNames.includes(n));
  const cars = trip
    ? rides.filter((r) => r.linked_event_id && trip.eventIds.includes(r.linked_event_id) && !r.is_public_transport && r.direction !== "Restaurant" && mine([r.driver, ...r.passengers]))
    : [];
  // There and back can be different cars: the one you came with, as that is the one most costs are made in.
  const car = cars.find((r) => r.direction === "Inbound") ?? cars[0];
  const room = rooms.find((r) => mine(r.occupants));

  const groups: SplitGroup[] = [
    { label: "Alleen ik", names: [me] },
    { label: "Mijn auto", names: car ? resolve([car.driver, ...car.passengers]) : [] },
    { label: "Mijn kamer", names: room ? resolve(room.occupants) : [] },
    { label: `Iedereen (${tripNames.length})`, names: tripNames },
  ];
  const key = (names: string[]) => [...names].sort().join("|");
  const seen = new Set<string>();
  return groups.filter((g, i) => {
    if (i > 0 && g.names.length < 2) return false;
    if (seen.has(key(g.names))) return false;
    seen.add(key(g.names));
    return true;
  });
}
