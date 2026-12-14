import { describe, expect, it } from "vitest";
import { billLink } from "./finance";
import type { Expense } from "../types";

const now = new Date("2026-03-20T12:00:00Z");
const bill = (id: string, patch: Partial<Expense> = {}): Expense => ({
  id, paid_by: "Sam", amount: 20, currency: "EUR", description: id, date: "2026-03-18", payment_url: `https://tikkie.me/pay/${id}`,
  shares: [{ id: "s", expense_id: id, participant: "Noor", amount: 10, status: "pending" }], ...patch,
});
const find = (...bills: Expense[]) => billLink(bills, ["Sam"], ["Noor"], "EUR", now)?.id;

describe("billLink", () => {
  it("takes the newest bill of mine that they still owe on", () => {
    expect(find(bill("oud", { date: "2026-03-10" }), bill("nieuw"))).toBe("nieuw");
  });

  it("skips bills without a link, of someone else, or already paid", () => {
    const paid = bill("betaald", { shares: [{ id: "s", expense_id: "betaald", participant: "Noor", amount: 10, status: "confirmed" }] });
    expect(find(bill("a", { payment_url: null }), bill("b", { paid_by: "Alex" }), paid)).toBeUndefined();
  });

  it("leaves out a Tikkie that has run out, but not another link that old", () => {
    expect(find(bill("oud", { date: "2026-03-01" }))).toBeUndefined();
    expect(find(bill("paypal", { date: "2026-03-01", payment_url: "https://paypal.me/sam" }))).toBe("paypal");
  });
});
