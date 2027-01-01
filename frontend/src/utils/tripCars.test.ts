import { describe, expect, it } from "vitest";
import { tripCars } from "./tripCars";
import type { Trip } from "./trips";
import type { Ride, User } from "../types";

const trip = { eventIds: ["d1", "d2"] } as unknown as Trip;
const users = [{ name: "Sam", aliases: ["Sammie"] }, { name: "Robin" }] as unknown as User[];
const ride = (over: Partial<Ride>) => ({ vehicle_type: "Car", direction: "Inbound", driver: "Sam", total_seats: 5, passengers: [], linked_event_id: "d1", ...over }) as Ride;

describe("tripCars", () => {
  it("counts a car once for there and back, also under an older name, with its most seats", () => {
    expect(tripCars(trip, [ride({}), ride({ direction: "Outbound", driver: "Sammie", linked_event_id: "d2", total_seats: 4 }), ride({ driver: "Robin", total_seats: 7 })], users))
      .toEqual({ cars: 2, seats: 12 });
  });

  it("leaves out public transport, cars to an activity and other events", () => {
    expect(tripCars(trip, [
      ride({ is_public_transport: true }), ride({ direction: "Restaurant", total_seats: 99 }), ride({ linked_event_id: "other" }),
    ], users)).toEqual({ cars: 0, seats: 0 });
  });
});
