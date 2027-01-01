import { getRideStatus } from "./rides";
import { groupPeople, isIn, type Person } from "./people";
import { listNames } from "./format";
import { ridersOf } from "./rehome";
import type { HotelRoom, Meal, Ride, User } from "../types";

/** A place on a list, with the names it is stored under. */
interface Place<T> {
  on: T;
  names: string[];
}

/** What somebody still has after signing off: it stays theirs, and taken for others, until it is given up as well. */
export interface HangsOn {
  seats: Place<Ride>[];
  /** Cars they drive themselves. */
  cars: Ride[];
  meals: Place<Meal>[];
  /** Seats in the cars to an activity, and in whose car. */
  mealSeats: (Place<Ride> & { driver: string | null })[];
  /** The cars they drive to an activity, under the name of the driver. */
  mealCars: { on: Ride; driver: string }[];
  rooms: Place<HotelRoom>[];
}

interface Input {
  /** Who signs off, as stored or by current name. */
  names: string[];
  rides: Ride[];
  meals: Meal[];
  users: User[];
  /** The days they sign off for. */
  dayIds?: string[];
  /** Only this activity, not the days. */
  meal?: Meal;
  /** Given when nothing of the trip is left for them: then the bed goes too. */
  rooms?: HotelRoom[];
}

const open = (ride: Ride) => ride.time_known === false || !["recent", "past"].includes(getRideStatus(ride.departure_time).status);

/** What hangs on a sign-up and can still be given up: a car that left or an activity that is over is left alone. */
export function hangsOn({ names, rides, meals, users, dayIds = [], meal, rooms = [] }: Input): HangsOn {
  const people = groupPeople(names, users);
  const theirs = (stored: string[]) => groupPeople(stored, users).filter((p) => people.some((q: Person) => isIn(p, q.identities))).flatMap((p) => p.names);
  const place = <T,>(on: T, stored: string[]): Place<T>[] => {
    const own = theirs(stored);
    return own.length > 0 ? [{ on, names: own }] : [];
  };
  const days = new Set(dayIds);
  const dayRides = meal ? [] : rides.filter((r) => r.direction !== "Restaurant" && days.has(r.linked_event_id ?? "") && open(r));
  const drives = (r: Ride) => !r.is_public_transport && theirs([r.driver]).length > 0;
  const theirMeals = (meal ? [meal] : meals.filter((m) => days.has(m.linked_event_id ?? "") && getRideStatus(m.time).status !== "past"));
  const mealIds = new Set(theirMeals.map((m) => m.id));
  const mealRides = rides.filter((r) => r.direction === "Restaurant" && mealIds.has(r.linked_meal_id ?? "") && open(r));
  return {
    seats: dayRides.filter((r) => !drives(r)).flatMap((r) => place(r, r.passengers)),
    cars: dayRides.filter(drives),
    // The activity itself is what they are signing off for: only what hangs on it is asked.
    meals: meal ? [] : theirMeals.flatMap((m) => place(m, m.participants ?? [])),
    mealSeats: mealRides.flatMap((r) => {
      const car = (r.restaurant_drivers ?? []).find((d) => theirs(d.passengers).length > 0);
      const inCar = car ? theirs(car.passengers) : [];
      const own = [...new Set([...inCar, ...theirs(r.passengers)])];
      return own.length > 0 ? [{ on: r, names: own, driver: car && theirs([car.name]).length === 0 ? car.name : null }] : [];
    }),
    mealCars: mealRides.flatMap((r) => (r.restaurant_drivers ?? []).filter((d) => theirs([d.name]).length > 0).map((d) => ({ on: r, driver: d.name }))),
    rooms: rooms.flatMap((r) => place(r, r.occupants)),
  };
}

/** Whether there is anything to ask about. Being on the list of an activity's cars without sitting in one is nothing. */
export const hangsAnything = (h: HangsOn): boolean =>
  h.seats.length + h.cars.length + h.meals.length + h.mealCars.length + h.rooms.length > 0 || h.mealSeats.some((s) => s.driver);

const WAY = { Inbound: "heen", Outbound: "terug", Restaurant: "" } as const;
const few = (names: string[]) => (names.length > 3 ? `${names.slice(0, 2).join(", ")} en ${names.length - 2} andere` : listNames(names));

/** What is still theirs, in one or two sentences: "Je staat nog in de auto van Sam (heen en terug), bij Diner en op kamer 204." */
export function hangsText(h: HangsOn, who: "me" | string[]): string {
  const cars = new Map<string, string[]>();
  for (const { on } of h.seats) {
    const key = on.is_public_transport ? "bij het ov" : `in de auto van ${on.driver}`;
    cars.set(key, [...new Set([...(cars.get(key) ?? []), WAY[on.direction]])]);
  }
  for (const s of h.mealSeats) if (s.driver) cars.set(`in de auto van ${s.driver}`, cars.get(`in de auto van ${s.driver}`) ?? []);
  const parts = [
    ...[...cars].map(([car, ways]) => (ways.length > 0 ? `${car} (${listNames(ways)})` : car)),
    ...(h.meals.length > 0 ? [`bij ${few(h.meals.map((m) => m.on.meal_name))}`] : []),
    ...(h.rooms.length > 0 ? [h.rooms.length === 1 && h.rooms[0].on.room_number ? `op kamer ${h.rooms[0].on.room_number}` : "op een hotelkamer"] : []),
  ];
  const me = who === "me";
  const several = !me && who.length > 1;
  const subject = me ? "Je" : listNames(who);
  const riders = [...new Set([...h.cars.flatMap((r) => ridersOf(r)), ...h.mealCars.flatMap(({ on, driver }) => on.restaurant_drivers?.find((d) => d.name === driver)?.passengers.filter((n) => n !== driver) ?? [])])];
  const ownCar = h.cars.length + h.mealCars.length > 0
    ? `${me ? "Je eigen auto" : several ? "Hun auto" : `De auto van ${who[0]}`} staat er ook nog${riders.length > 0 ? `, met ${few(riders)} erin. ${riders.length === 1 ? "Die krijgt" : "Zij krijgen"} dan een bericht${h.cars.length > 0 ? ", en een andere auto als er plek is" : ""}` : ""}.`
    : "";
  return [parts.length > 0 && `${subject} ${me || !several ? "staat" : "staan"} nog ${listNames(parts)}.`, ownCar].filter(Boolean).join(" ");
}
