import { describe, expect, it } from "vitest";
import { dayOfTime } from "./trips";
import type { CalendarEvent } from "../types";

const day = (id: string, date: string): CalendarEvent => ({ id, date, event_name: "Con", multi_day_id: "ev", participants: [] } as unknown as CalendarEvent);
const events = [day("fri", "2099-07-10"), day("sat", "2099-07-11")];

describe("dayOfTime", () => {
  it("puts something typed for Saturday under Saturday, not under the day the form opened on", () => {
    expect(dayOfTime(events, "fri", "2099-07-11T18:00")).toBe("sat");
  });

  it("counts the small hours to the evening before, when asked", () => {
    expect(dayOfTime(events, "fri", "2099-07-11T01:30", true)).toBe("fri");
    expect(dayOfTime(events, "fri", "2099-07-12T01:30", true)).toBe("sat");
    expect(dayOfTime(events, "fri", "2099-07-11T01:30")).toBe("sat");
  });

  it("leaves the day alone outside the trip", () => {
    expect(dayOfTime(events, "fri", "2099-08-01T18:00")).toBeUndefined();
  });
});
