import { describe, expect, it } from "vitest";
import { carsInstead, needsRehoming, overfullCar, ridersOf, suggestCars } from "./rehome";
import type { Ride, User } from "../types";

const car = (id: string, driver: string, riders: string[], seats: number, extra: Partial<Ride> = {}): Ride => ({
  id, driver, direction: "Inbound", linked_event_id: "d1", departure_time: "2099-07-10T09:00", start_location: "Lelystad",
  passengers: [driver, ...riders], total_seats: seats, seats_left: seats - riders.length - 1, is_full: seats - riders.length - 1 === 0,
  is_public_transport: false, ...extra,
} as Ride);

const gone = car("sam", "Sam", ["Kim", "Lou", "Mo"], 5);

describe("rehome", () => {
  it("does not take a driver under a former name for a passenger", () => {
    const users = [{ id: "s", name: "Sam", aliases: ["sam_old"] }] as unknown as User[];
    expect(ridersOf(car("x", "Sam", ["sam_old", "Kim"], 5), users)).toEqual(["Kim"]);
  });

  it("fills the emptiest car first and leaves who does not fit without one", () => {
    const rides = [gone, car("bram", "Bram", ["Eva"], 3), car("noor", "Noor", [], 2), car("vol", "Vol", ["A"], 2)];
    expect(suggestCars(gone, rides)).toEqual({ Kim: "bram", Lou: "noor", Mo: "" });
  });

  it("offers only cars the same way on the same day", () => {
    const rides = [
      gone, car("terug", "A", [], 4, { direction: "Outbound" }), car("morgen", "B", [], 4, { linked_event_id: "d2" }),
      car("trein", "C", [], 4, { is_public_transport: true }),
    ];
    expect(carsInstead(gone, rides)).toEqual([]);
  });

  it("sees a car that gets too many people", () => {
    const rides = [gone, car("bram", "Bram", [], 2)];
    expect(overfullCar(gone, rides, { Kim: "bram", Lou: "bram", Mo: "" })?.id).toBe("bram");
    expect(overfullCar(gone, rides, { Kim: "bram", Lou: "", Mo: "" })).toBeUndefined();
  });

  it("only asks for a car with passengers", () => {
    expect(needsRehoming(gone)).toBe(true);
    expect(needsRehoming(car("x", "X", [], 4))).toBe(false);
  });
});
