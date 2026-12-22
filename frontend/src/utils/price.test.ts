import { describe, expect, it } from "vitest";
import { parsePrice } from "./price";

describe("parsePrice", () => {
  it("reads a price the way people type it", () => {
    expect(["85", "85,50", "85.5", "€ 85", ""].map(parsePrice)).toEqual([85, 85.5, 85.5, 85, 0]);
  });

  it("does not turn something else into a free ticket", () => {
    expect(["abc", "12,50 euro", "-5", "1.250,00", "8,505"].map(parsePrice)).toEqual([null, null, null, null, null]);
  });
});
