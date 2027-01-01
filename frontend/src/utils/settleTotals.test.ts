import { describe, expect, it } from "vitest";
import { amountLines, settleTotals } from "./finance";
import { carOfPerson } from "./restaurantCars";
import type { Expense, SettleUpOverview, User } from "../types";

const expense = (id: string, paid_by: string, shares: [string, number, string?, string?][]) =>
  ({
    id, paid_by, currency: "EUR", date: "2027-01-02", description: id,
    shares: shares.map(([participant, amount, status = "pending", settlement_id = null]) => ({ participant, amount, status, settlement_id })),
  }) as unknown as Expense;

describe("amountLines", () => {
  const list = [
    expense("diner", "Sam", [["Gavin", 20], ["Noor", 20]]),
    expense("benzine", "Gavin", [["Sam", 5]]),
    expense("oud", "Sam", [["Gavin", 9, "confirmed"]]),
    expense("bezig", "Sam", [["Gavin", 7, "pending", "s1"]]),
  ];

  it("lists what makes up the amount between two people, both ways", () => {
    expect(amountLines(list, ["Gavin"], ["Sam"], "EUR").map((l) => [l.expense.id, l.amount])).toEqual([["diner", 20], ["benzine", -5]]);
  });

  it("lists only what is in a payment under way", () => {
    expect(amountLines(list, ["Gavin"], ["Sam"], "EUR", "s1").map((l) => l.expense.id)).toEqual(["bezig"]);
  });
});

describe("settleTotals", () => {
  const overview = {
    items: [
      { direction: "i_owe", amount: 33.4, currency: "EUR" },
      { direction: "owes_me", amount: 4.75, currency: "EUR" },
      { direction: "even", amount: 0, currency: "EUR" },
    ],
    settlements: [
      { status: "requested", from_user_id: "me", to_user_id: "a", amount: 6, currency: "EUR" },
      { status: "claimed", from_user_id: "me", to_user_id: "b", amount: 100, currency: "EUR" },
      { status: "claimed", from_user_id: "c", to_user_id: "me", amount: 2, currency: "EUR" },
      { status: "confirmed", from_user_id: "me", to_user_id: "a", amount: 50, currency: "EUR" },
    ],
  } as unknown as SettleUpOverview;

  it("adds up the rows of Afrekenen, without what you already said you paid", () => {
    const [t] = settleTotals(overview, "me")!;
    expect(t.pay).toBeCloseTo(39.4);
    expect(t.get).toBeCloseTo(6.75);
  });

  it("keeps another currency apart", () => {
    const items = [...overview.items, { ...overview.items[0], amount: 3000, currency: "JPY", counterparty: "Kim" }];
    const totals = settleTotals({ ...overview, items }, "me")!;
    expect(totals.map((x) => [x.currency, x.payTo.includes("Kim")])).toEqual([["EUR", false], ["JPY", true]]);
    expect([totals[1].pay, totals[0].pay]).toEqual([3000, settleTotals(overview, "me")![0].pay]);
  });
});

describe("carOfPerson", () => {
  const users = [{ id: "1", name: "Sam", aliases: ["samdraws"] }] as unknown as User[];

  it("finds somebody under an older name, and says whether they drive", () => {
    const cars = [{ name: "Bram", seats: 4, passengers: ["Bram", "samdraws"] }];
    expect(carOfPerson("Sam", cars, users)).toEqual({ car: cars[0], drives: false, names: ["samdraws"] });
    expect(carOfPerson("Bram", cars, users)?.drives).toBe(true);
    expect(carOfPerson("Noor", cars, users)).toBeUndefined();
  });
});
