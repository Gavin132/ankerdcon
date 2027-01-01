import { describe, expect, it } from "vitest";
import { hangsAnything, hangsOn, hangsText } from "./signOff";
import type { HotelRoom, Meal, Ride, User } from "../types";

const users = ["Sam", "Kim", "Bram"].map((name) => ({ id: name, name, aliases: name === "Kim" ? ["kimmie"] : [] }) as unknown as User);
const ride = (id: string, extra: Partial<Ride>): Ride => ({
  id, direction: "Inbound", driver: "Sam", passengers: ["Sam", "kimmie"], linked_event_id: "d1", departure_time: "2099-07-10T09:00", is_public_transport: false, ...extra,
} as Ride);
const dinner = { id: "m1", meal_name: "Diner", linked_event_id: "d1", time: "2099-07-10T18:00", participants: ["Kim"] } as Meal;
const room = { id: "r", room_number: "204", occupants: ["Kim", "Bram"] } as HotelRoom;
const base = { users, rides: [] as Ride[], meals: [] as Meal[], names: ["Kim"], dayIds: ["d1"] };

describe("signing off", () => {
  it("finds the seat, the activity and the bed, also under a former name", () => {
    const h = hangsOn({ ...base, rides: [ride("in", {}), ride("back", { direction: "Outbound" })], meals: [dinner], rooms: [room] });
    expect(h.seats.map((s) => [s.on.id, s.names])).toEqual([["in", ["kimmie"]], ["back", ["kimmie"]]]);
    expect(hangsText(h, "me")).toBe("Je staat nog in de auto van Sam (heen en terug), bij Diner en op kamer 204.");
    expect(hangsText(h, ["Kim"])).toMatch(/^Kim staat nog /);
  });

  it("asks nothing when nothing is left, on another day or in a car that has gone", () => {
    expect(hangsAnything(hangsOn({ ...base, rides: [ride("other", { linked_event_id: "d2" }), ride("gone", { departure_time: "2020-01-01T09:00" })] }))).toBe(false);
  });

  it("keeps your own car apart from a seat, and names who rides along", () => {
    const h = hangsOn({ ...base, names: ["Sam"], rides: [ride("in", {})] });
    expect(h.seats).toEqual([]);
    expect(h.cars.map((r) => r.id)).toEqual(["in"]);
    expect(hangsText(h, "me")).toContain("met kimmie erin");
  });

  it("only looks at the cars to an activity when that is what you leave", () => {
    const toDinner = ride("eat", { direction: "Restaurant", linked_meal_id: "m1", driver: "", passengers: ["Kim", "Sam"], restaurant_drivers: [{ name: "Sam", seats: 4, passengers: ["Kim"] }] } as Partial<Ride>);
    const h = hangsOn({ ...base, dayIds: [], meal: dinner, meals: [dinner], rides: [toDinner, ride("in", {})] });
    expect([h.seats.length, h.meals.length, h.mealSeats.length]).toEqual([0, 0, 1]);
    expect(hangsText(h, "me")).toBe("Je staat nog in de auto van Sam.");
    expect(hangsOn({ ...base, names: ["Sam"], dayIds: [], meal: dinner, rides: [toDinner] }).mealCars).toHaveLength(1);
  });

  it("does not say a driver is still in their own car to an activity", () => {
    const own = ride("eat", { direction: "Restaurant", linked_meal_id: "m1", driver: "", passengers: ["Kim", "Sam"], restaurant_drivers: [{ name: "Sam", seats: 4, passengers: ["Sam", "Kim"] }] } as Partial<Ride>);
    expect(hangsText(hangsOn({ ...base, names: ["Sam"], dayIds: [], meal: dinner, rides: [own] }), ["Sam"])).toMatch(/^De auto van Sam staat er ook nog, met Kim erin/);
  });
});
