import { describe, expect, it } from "vitest";
import { concernsMember } from "./expenses";
import type { Expense } from "../types";

const bill = (patch: Partial<Expense>): Expense =>
  ({ id: "e", paid_by: "Sam", amount: 30, currency: "EUR", description: "Eten", date: "2026-01-01", shares: [], ...patch });
const share = (participant: string) => ({ id: "s", expense_id: "e", participant, amount: 10, status: "pending" as const });
const me = ["Noor", "noortje"];

describe("concernsMember", () => {
  it("takes what I paid or have a share in, under any of my names", () => {
    expect(concernsMember(bill({ paid_by: "noortje" }), me, undefined)).toBe(true);
    expect(concernsMember(bill({ shares: [share("Noor")] }), me, ["Sam"])).toBe(true);
    expect(concernsMember(bill({ shares: [share("Alex")] }), me, ["Noor"])).toBe(false);
  });

  it("keeps a fill-in-yourself bill I may still have a part in, on my own events", () => {
    const open = bill({ open_split: true });
    expect(concernsMember(open, me, undefined)).toBe(true);
    expect(concernsMember(open, me, ["Sam", "Noor"])).toBe(true);
    expect(concernsMember(open, me, ["Sam"])).toBe(false);
  });

  it("leaves out a fill-in-yourself bill that is fully claimed by others", () => {
    expect(concernsMember(bill({ open_split: true, amount: 10, shares: [share("Alex")] }), me, undefined)).toBe(false);
  });
});
