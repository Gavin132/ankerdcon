import { describe, expect, it } from "vitest";
import { parkedSpotOf } from "./parkedCar";
import type { ParkingSpot, Ride } from "../types";

const spot = { id: "p1", trip_id: "t1", driver: "Sam", lat: 52, lng: 5, placed_by: "Sam" } as ParkingSpot;
const ride = (over: Partial<Ride>) => ({ driver: "Sam", direction: "Outbound", departure_time: "2027-04-15 17:00", ...over }) as Ride;
const at = (iso: string) => new Date(iso).getTime();

describe("parkedSpotOf", () => {
  it("is the spot of the driver while the car is still there", () => {
    expect(parkedSpotOf([spot], [ride({})], "Sam", at("2027-04-15T18:00"))).toBe(spot);
    expect(parkedSpotOf([spot], [], "Sam", at("2027-04-15T18:00"))).toBe(spot);
  });
  it("is gone two hours after the car left", () => {
    expect(parkedSpotOf([spot], [ride({})], "Sam", at("2027-04-15T19:30"))).toBeUndefined();
  });
  it("is nothing for a driver who parked nowhere", () => {
    expect(parkedSpotOf([spot], [], "Lotte", at("2027-04-15T12:00"))).toBeUndefined();
  });
  it("stays while the way home has no time yet", () => {
    expect(parkedSpotOf([spot], [ride({ departure_time: "" })], "Sam", at("2027-04-16T12:00"))).toBe(spot);
  });
});
