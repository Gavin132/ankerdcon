import { describe, expect, it } from "vitest";
import { carRegistrations } from "./bringCar";
import type { Trip } from "./trips";
import type { User } from "../types";

const day = (id: string, date: string, participants: string[] = []) => ({
  date: new Date(`${date}T12:00`),
  ev: { id, location: "Brussels Expo", participants },
});
const trip = { isHotel: true, days: [day("a", "2026-12-30"), day("b", "2027-01-01")] } as unknown as Trip;

describe("carRegistrations", () => {
  it("makes the ride there on the first day and back on the last, without a time", () => {
    const rides = carRegistrations(trip, "Sam", 4, []);
    expect(rides.map((r) => [r.direction, r.linked_event_id, r.departure_time])).toEqual([
      ["Inbound", "a", "2026-12-30T23:59"],
      ["Outbound", "b", "2027-01-01T23:59"],
    ]);
    expect(rides.every((r) => r.time_known === false && r.total_seats === 4)).toBe(true);
  });

  it("puts the car on the only day the driver comes, under any of their names", () => {
    const some = { isHotel: true, days: [day("a", "2026-12-30", ["Kim"]), day("b", "2027-01-01", ["sammie"])] } as unknown as Trip;
    const users = [{ name: "Sam", aliases: ["Sammie"] }] as unknown as User[];
    expect(carRegistrations(some, "Sam", 4, users).map((r) => r.linked_event_id)).toEqual(["b", "b"]);
  });

  it("makes only the way that was asked for", () => {
    expect(carRegistrations(trip, "Sam", 4, [], "Outbound").map((r) => [r.direction, r.linked_event_id])).toEqual([["Outbound", "b"]]);
  });

  it("goes there and back on every day when there is no hotel", () => {
    const noHotel = { ...trip, isHotel: false } as Trip;
    expect(carRegistrations(noHotel, "Sam", 4, []).map((r) => [r.direction, r.linked_event_id])).toEqual([
      ["Inbound", "a"],
      ["Outbound", "a"],
      ["Inbound", "b"],
      ["Outbound", "b"],
    ]);
  });
});
