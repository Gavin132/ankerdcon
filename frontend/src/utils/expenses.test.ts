import { describe, expect, it } from "vitest";
import { unclaimedAmount } from "./expenses";
import type { Expense } from "../types";

const bill = (open_split: boolean, amount: number, shares: number[]) =>
  ({ open_split, amount, shares: shares.map((a) => ({ amount: a, status: "confirmed" })) }) as unknown as Expense;

describe("unclaimedAmount", () => {
  it("is what is left of a bill people fill in themselves", () => {
    expect(unclaimedAmount(bill(true, 110.5, [12.5]))).toBe(98);
    expect(unclaimedAmount(bill(true, 20, []))).toBe(20);
    expect(unclaimedAmount(bill(true, 0.3, [0.1, 0.2]))).toBe(0);
  });

  it("is nothing for a split made up front", () => {
    expect(unclaimedAmount(bill(false, 20, [10]))).toBe(0);
  });
});
