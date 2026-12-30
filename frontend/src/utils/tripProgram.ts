import { getNow } from "../store/time.store";
import { parseEventDate, toDateKey } from "./date";
import { isOwnName } from "./people";
import { tripMeals, tripPhase, tripRides, type Trip } from "./trips";
import type { TodayPlan } from "./today";
import type { Meal, Ride } from "../types";

export type ProgramItem = { kind: "ride"; id: string; at: string; ride: Ride } | { kind: "meal"; id: string; at: string; meal: Meal };
export interface ProgramDay {
  key: string;
  date: Date;
  items: ProgramItem[];
}

const minutesOf = (value: string) => value.replace("T", " ").slice(0, 16);

/**
 * The trip by the clock: your own rides and everything that is planned, whether you are in it or not, per day. During
 * the event only what is still to come, without what the "Vandaag" block above it already shows (`today`).
 */
export function tripProgram(trip: Trip, { rides, meals, myNames, today }: { rides: Ride[]; meals: Meal[]; myNames: string[]; today?: TodayPlan }): ProgramDay[] {
  const shown = new Set([...(today?.rides ?? []), ...(today?.rideHome ? [today.rideHome] : []), ...(today?.meals ?? []), ...(today?.tomorrow ?? [])].map((x) => x.id));
  const now = getNow();
  const from = tripPhase(trip) === "live" ? `${toDateKey(now)} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}` : "";
  const items: ProgramItem[] = [
    ...tripRides(rides, meals, trip)
      .filter((r) => r.direction !== "Restaurant" && [r.driver, ...r.passengers].some((n) => isOwnName(myNames, n)))
      .map((ride) => ({ kind: "ride" as const, id: ride.id, at: minutesOf(ride.departure_time), ride })),
    ...tripMeals(meals, trip).map((meal) => ({ kind: "meal" as const, id: meal.id, at: minutesOf(meal.time), meal })),
  ];
  const days = new Map<string, ProgramDay>();
  for (const item of items.sort((a, b) => a.at.localeCompare(b.at))) {
    const key = item.at.slice(0, 10);
    const date = parseEventDate(key);
    if (!date || shown.has(item.id) || item.at < from) continue;
    const day = days.get(key) ?? { key, date, items: [] };
    day.items.push(item);
    days.set(key, day);
  }
  return [...days.values()];
}
