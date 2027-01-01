import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { justOver } from "./trips";
import type { CalendarEvent } from "../types";

const day = (id: string, trip: string, date: string, participants: string[]) =>
  ({ id, multi_day_id: trip, event_name: trip, date, participants }) as unknown as CalendarEvent;
const events = [
  day("a1", "older", "2027-01-01", ["Gavin"]),
  day("b1", "con", "2027-01-08", ["Gavin"]),
  day("b2", "con", "2027-01-09", ["Sam"]),
  day("c1", "other", "2027-01-10", ["Sam"]),
];

describe("justOver", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const on = (d: number) => {
    vi.setSystemTime(new Date(2027, 0, d, 12));
    return justOver(events, ["Gavin"])?.title;
  };

  it("is the last trip you were on, not one of others", () => expect(on(12)).toBe("con"));
  it("waits for the last day of the trip to be over", () => expect(on(9)).toBe("older"));
  it("stops two weeks after it", () => {
    expect(on(23)).toBe("con");
    expect(on(24)).toBeUndefined();
  });
});
