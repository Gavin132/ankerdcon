import { describe, expect, it } from "vitest";
import { carRegistrations } from "./bringCar";
import type { Trip } from "./trips";

const day = (id: string, date: string) => ({ date: new Date(`${date}T12:00`), ev: { id, location: "Brussels Expo" } });
const trip = { isHotel: false, days: [day("a", "2026-12-30"), day("b", "2027-01-01")] } as unknown as Trip;

describe("carRegistrations", () => {
  it("makes the ride there on the first day and back on the last, without a time", () => {
    const rides = carRegistrations(trip, "Sam", 4);
    expect(rides.map((r) => [r.direction, r.linked_event_id, r.departure_time])).toEqual([
      ["Inbound", "a", "2026-12-30T23:59"],
      ["Outbound", "b", "2027-01-01T23:59"],
    ]);
    expect(rides.every((r) => r.time_known === false && r.total_seats === 4)).toBe(true);
  });
});
