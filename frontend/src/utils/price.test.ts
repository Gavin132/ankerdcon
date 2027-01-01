import { describe, expect, it } from "vitest";
import { parsePrice, priceText } from "./price";

describe("parsePrice", () => {
  it("reads a price the way people type it", () => {
    expect(["85", "85,50", "85.5", "€ 85", ""].map(parsePrice)).toEqual([85, 85.5, 85.5, 85, 0]);
  });

  it("does not turn something else into a free ticket", () => {
    expect(["abc", "12,50 euro", "-5", "8,505", "1.25.00", "12.5000"].map(parsePrice)).toEqual([null, null, null, null, null, null]);
  });

  it("reads the dot of a thousand as one, not as cents", () => {
    expect(["1.250,00", "1.250", "12.345,5", "1.250.000", "45,-"].map(parsePrice)).toEqual([1250, 1250, 12345.5, 1250000, 45]);
  });

  it("writes an amount the way it is typed", () => {
    expect([22.86, 15, 12.5, 0, null].map(priceText)).toEqual(["22,86", "15", "12,50", "", ""]);
  });
});
