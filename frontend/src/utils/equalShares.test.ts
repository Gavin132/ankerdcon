import { describe, expect, it } from "vitest";
import { equalShares } from "./equalShares";

const amounts = (total: number, currency: string) => equalShares(total, ["Kim", "Sam", "Noor"], "Sam", currency).map((s) => s.amount);

describe("equalShares", () => {
  it("adds up to the bill, the odd cent with the payer", () => expect(amounts(10, "EUR")).toEqual([3.33, 3.34, 3.33]));
  it("never asks for part of a yen", () => {
    expect(amounts(1000, "JPY")).toEqual([333, 334, 333]);
    expect(amounts(3000, "JPY")).toEqual([1000, 1000, 1000]);
  });
});
