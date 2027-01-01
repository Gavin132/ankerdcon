import { describe, expect, it } from "vitest";
import { parseEventDate } from "./date";

describe("parseEventDate", () => {
  it("reads both notations", () => {
    expect(parseEventDate("2026-09-25")?.getDate()).toBe(25);
    expect(parseEventDate("25-09-2026")?.getMonth()).toBe(8);
  });

  it("says no to a day that does not exist instead of rolling into the next month", () => {
    expect(parseEventDate("2026-02-31")).toBeNull();
    expect(parseEventDate("31-02-2026")).toBeNull();
    expect(parseEventDate("2026-13-01")).toBeNull();
    expect(parseEventDate("")).toBeNull();
  });
});
