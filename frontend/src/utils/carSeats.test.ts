import { describe, expect, it } from "vitest";
import { usualSeats } from "./carSeats";
import type { Ride } from "../types";

const ride = (driver: string, at: string, total_seats: number) =>
  ({ driver, departure_time: at, total_seats, vehicle_type: "Car" }) as unknown as Ride;
const mine = (n: string) => n === "Sam";

describe("usualSeats", () => {
  it("takes the car of your latest ride", () => {
    expect(usualSeats([ride("Sam", "2026-01-01", 4), ride("Sam", "2026-05-01", 7), ride("Kim", "2026-09-01", 2)], mine)).toBe(7);
  });

  it("falls back to five, and ignores the 99 of a restaurant ride", () => {
    expect(usualSeats([], mine)).toBe(5);
    expect(usualSeats([ride("Sam", "2026-01-01", 99)], mine)).toBe(5);
  });
});
