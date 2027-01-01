import { describe, expect, it } from "vitest";
import { nextFirst, toDateKey } from "./date";

describe("nextFirst", () => {
  it("puts what is still coming first in order, then what is over, the latest first", () => {
    const at = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); return `${toDateKey(d)}T12:00`; };
    const times = [at(-5), at(9), at(-1), at(2)];
    expect(nextFirst(times, (t) => t)).toEqual([times[3], times[1], times[2], times[0]]);
  });
});
