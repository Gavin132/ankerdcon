import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayPlan } from "./today";
import { buildTrips } from "./trips";
import type { CalendarEvent, HotelRoom, Meal, ParkingSpot, Ride } from "../types";

const day = (id: string, date: string, participants: string[]) =>
  ({ id, multi_day_id: "t1", event_name: "Con", date, participants }) as unknown as CalendarEvent;
const [trip] = buildTrips([day("d1", "2027-01-02", ["Gavin", "Sam"]), day("d2", "2027-01-03", ["Sam"])]);

const ride = (id: string, direction: string, linked_event_id: string, driver: string, passengers: string[]) =>
  ({ id, direction, linked_event_id, driver, passengers, departure_time: "2027-01-02 07:15" }) as unknown as Ride;

const data = {
  rides: [ride("heen", "Inbound", "d1", "Sam", ["Gavin"]), ride("terug", "Outbound", "d2", "Sam", ["Gavin"]), ride("other", "Inbound", "d1", "Noor", [])],
  meals: [{ id: "m1", time: "2027-01-02 19:00", linked_event_id: "d1", participants: ["Gavin"] }] as unknown as Meal[],
  rooms: [{ id: "r1", occupants: ["Gavin"] }] as unknown as HotelRoom[],
  spots: [{ id: "p1", driver: "sam" }, { id: "p2", driver: "Noor" }] as unknown as ParkingSpot[],
  myNames: ["Gavin"],
};

describe("todayPlan", () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2027, 0, 2, 9) }));
  afterEach(() => void vi.useRealTimers());

  it("is today's rides, your driver's parking spot, your room and your activities", () => {
    const plan = todayPlan(trip, data)!;
    expect(plan.rides.map((r) => r.id)).toEqual(["heen"]);
    expect(plan.spots.map((s) => s.id)).toEqual(["p1"]);
    expect(plan.room?.id).toBe("r1");
    expect(plan.meals.map((m) => m.id)).toEqual(["m1"]);
  });

  it("drops a ride two hours after it left, and keeps one without a time", () => {
    const late = { ...data, rides: [ride("heen", "Inbound", "d1", "Sam", ["Gavin"]), { ...ride("open", "Inbound", "d1", "Sam", ["Gavin"]), time_known: false } as Ride] };
    vi.setSystemTime(new Date(2027, 0, 2, 9, 14));
    expect(todayPlan(trip, late)!.rides.map((r) => r.id)).toEqual(["heen", "open"]);
    vi.setSystemTime(new Date(2027, 0, 2, 9, 16));
    expect(todayPlan(trip, late)!.rides.map((r) => r.id)).toEqual(["open"]);
  });

  it("also shows your ride home when it leaves on a later day", () => {
    const home = { ...ride("terug", "Outbound", "d2", "Sam", ["Gavin"]), departure_time: "2027-01-03 17:00" } as Ride;
    const plan = todayPlan(trip, { ...data, rides: [ride("heen", "Inbound", "d1", "Sam", ["Gavin"]), home] })!;
    expect(plan.rides.map((r) => r.id)).toEqual(["heen"]);
    expect(plan.rideHome?.id).toBe("terug");
  });

  it("has no ride home when there is none, or when it is a ride you are not in", () => {
    const other = { ...ride("terug", "Outbound", "d2", "Noor", []), departure_time: "2027-01-03 17:00" } as Ride;
    expect(todayPlan(trip, { ...data, rides: [other] })!.rideHome).toBeUndefined();
  });

  it("drops an activity three hours after it started", () => {
    vi.setSystemTime(new Date(2027, 0, 2, 21, 59));
    expect(todayPlan(trip, data)!.meals).toHaveLength(1);
    vi.setSystemTime(new Date(2027, 0, 2, 22, 1));
    expect(todayPlan(trip, data)!.meals).toHaveLength(0);
  });

  it("is nothing on a day you are not signed up for", () => {
    vi.setSystemTime(new Date(2027, 0, 3, 9));
    expect(todayPlan(trip, data)).toBeUndefined();
  });
});
