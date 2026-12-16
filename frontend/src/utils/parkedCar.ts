import type { ParkingSpot, Ride } from "../types";

/** How long a parking pin lingers after its car's planned departure. */
export const PARKING_LINGER_MS = 2 * 60 * 60 * 1000;

/** The Outbound ride of a driver that a parking pin belongs to: the latest if there are several. */
export function latestOutbound(rides: Ride[], driver: string): Ride | null {
  const own = rides.filter((r) => r.direction === "Outbound" && r.driver === driver);
  return [...own].sort((a, b) => b.departure_time.localeCompare(a.departure_time))[0] ?? null;
}

/** The car has already left: its way home started more than `PARKING_LINGER_MS` ago. A ride without a time never has. */
export function carHasLeft(outbound: Ride | null, nowMs: number): boolean {
  if (!outbound) return false;
  const departed = new Date(outbound.departure_time.replace(" ", "T")).getTime();
  return !isNaN(departed) && nowMs - departed > PARKING_LINGER_MS;
}

/** Where this driver's car is parked on the trip, unless it has left again. */
export function parkedSpotOf(spots: ParkingSpot[], rides: Ride[], driver: string, nowMs: number): ParkingSpot | undefined {
  const spot = spots.find((s) => s.driver === driver);
  if (!spot || carHasLeft(latestOutbound(rides, driver), nowMs)) return undefined;
  return spot;
}
