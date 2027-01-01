import { afterEach, describe, expect, it } from "vitest";
import { useTimeStore } from "../store/time.store";
import { dayLabel, formatTicketSaleStart, ticketSaleLine } from "./format";

describe("dayLabel", () => {
  afterEach(() => useTimeStore.getState().setOverride(null));

  it("leaves the year out when it is this year", () => {
    useTimeStore.getState().setOverride(new Date(2026, 11, 16, 12, 0));
    expect(dayLabel(new Date(2026, 11, 15))).toBe("di 15 dec");
  });

  it("adds the year when it is another one", () => {
    useTimeStore.getState().setOverride(new Date(2026, 11, 16, 12, 0));
    expect(dayLabel(new Date(2027, 0, 8))).toBe("vr 8 jan 2027");
  });
});

describe("ticket sale start", () => {
  afterEach(() => useTimeStore.getState().setOverride(null));

  it("shows no time for a date without one (it used to say om 01:00)", () => {
    expect(formatTicketSaleStart("2026-11-05")).toBe("donderdag 5 november");
    expect(formatTicketSaleStart("2026-11-05T10:00")).toBe("donderdag 5 november om 10:00");
  });

  it("says the sale has started once the moment has passed", () => {
    useTimeStore.getState().setOverride(new Date(2026, 10, 4, 12, 0));
    expect(ticketSaleLine("2026-11-05")).toBe("verkoop start donderdag 5 november");
    useTimeStore.getState().setOverride(new Date(2026, 10, 5, 0, 1));
    expect(ticketSaleLine("2026-11-05")).toBe("verkoop is gestart");
  });
});
