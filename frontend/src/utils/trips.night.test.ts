import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { todayPlan } from "./today";
import { buildTrips, currentTripId, isTripOver, tripPhase, tripTodayKey } from "./trips";
import type { CalendarEvent, Ride } from "../types";

const day = (id: string, trip: string, date: string) =>
  ({ id, multi_day_id: trip, event_name: trip, date, participants: ["Gavin"] }) as unknown as CalendarEvent;
const events = [day("d1", "con", "2027-01-02"), day("d2", "con", "2027-01-03"), day("x1", "other", "2027-02-01")];
const con = buildTrips(events).find((t) => t.id === "con")!;
const home = { id: "terug", direction: "Outbound", linked_event_id: "d2", driver: "Sam", passengers: ["Gavin"], departure_time: "2027-01-04 00:30" } as unknown as Ride;

describe("the night after the last day", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("still belongs to the event, with the ride home", () => {
    vi.setSystemTime(new Date(2027, 0, 4, 0, 10));
    expect([isTripOver(con), tripPhase(con), currentTripId(events, ["Gavin"])]).toEqual([false, "live", "con"]);
    const plan = todayPlan(con, { rides: [home], meals: [], rooms: [], spots: [], myNames: ["Gavin"] });
    expect(plan?.rides.map((r) => r.id)).toEqual(["terug"]);
  });
  it("ends at five", () => {
    vi.setSystemTime(new Date(2027, 0, 4, 5, 0));
    expect([isTripOver(con), tripPhase(con), currentTripId(events, ["Gavin"])]).toEqual([true, "past", "other"]);
  });
  it("is not there between two days: then it is the next day", () => {
    vi.setSystemTime(new Date(2027, 0, 3, 0, 10));
    expect(tripTodayKey(con.days)).toBe("2027-01-03");
  });
});
