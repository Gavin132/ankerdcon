import { describe, expect, it } from "vitest";
import { timeLeft } from "./countdown";

describe("timeLeft", () => {
  const start = new Date(2027, 0, 8);

  it("splits what is left into days, hours, minutes and seconds", () => {
    expect(timeLeft(start, new Date(2027, 0, 5, 21, 58, 57))).toEqual({ days: 2, hours: 2, minutes: 1, seconds: 3 });
    expect(timeLeft(start, new Date(2027, 0, 7, 23, 59, 59))).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 1 });
  });

  it("stops at zero", () => {
    expect(timeLeft(start, new Date(2027, 0, 8, 9))).toEqual({ days: 0, hours: 0, minutes: 0, seconds: 0 });
  });

  it("keeps whole days over a clock change", () => {
    expect(timeLeft(new Date(2027, 3, 2), new Date(2027, 2, 20))).toEqual({ days: 13, hours: 0, minutes: 0, seconds: 0 });
  });
});
