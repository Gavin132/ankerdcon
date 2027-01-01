import { isOwnName } from "./people";
import type { Ride } from "../types";

/** Your own place on a list of stored names, which may use an older name or your Discord username. */
export const ownEntries = (stored: string[], myNames: string[]): string[] => stored.filter((n) => isOwnName(myNames, n));

/** "Sam", or "3 personen", for a toast or a button. */
export const whoText = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} personen`);

/**
 * The other car somebody is already in (or drives) going the same way on the same day as `ride`: nobody can be in two.
 * Restaurant cars and public transport do not count. Mirrors `_seats_elsewhere` in the backend's rides router.
 */
export function sameWayCar(ride: Ride, rides: Ride[], myNames: string[]): Ride | undefined {
  if (ride.is_public_transport || ride.direction === "Restaurant" || !ride.linked_event_id) return undefined;
  return rides.find(
    (r) =>
      r.id !== ride.id && !r.is_public_transport && r.direction === ride.direction && r.linked_event_id === ride.linked_event_id &&
      ownEntries([r.driver, ...r.passengers], myNames).length > 0,
  );
}
