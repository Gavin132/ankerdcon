import { describe, expect, it } from "vitest";
import { unpaidAfter } from "./openPoints";
import { buildTrips } from "./trips";
import type { CalendarEvent, Expense, ExpenseShare } from "../types";

const day = (id: string, date: string): CalendarEvent => ({
  id, event_name: id, date, has_con: true, is_hotel: false, event_type: "con", participants: ["Sam", "Kim", "Lou"],
});
const share = (participant: string, amount: number, status: ExpenseShare["status"]) => ({ id: participant, participant, amount, status }) as ExpenseShare;
const bill = (linked_event_id: string, shares: ExpenseShare[]) =>
  ({ id: `e-${linked_event_id}`, description: "Hotel", amount: 30, currency: "EUR", paid_by: "Sam", date: "2020-01-01", linked_event_id, shares }) as Expense;

describe("unpaidAfter", () => {
  const trips = buildTrips([day("oud", "2020-01-01"), day("later", "2020-05-01"), day("betaald", "2020-03-01"), day("straks", "2099-01-01")]);

  it("lists only events that are over with money open, the last one first", () => {
    const open = [share("Kim", 10, "pending"), share("Lou", 10, "confirmed"), share("Sam", 10, "pending")];
    const result = unpaidAfter(trips, [
      bill("oud", open), bill("later", [share("Kim", 10, "pending"), share("Lou", 5, "pending")]),
      bill("betaald", [share("Kim", 10, "confirmed")]), bill("straks", open),
    ], []);
    // Sam paid the bill, so Sam's own share is not open.
    expect(result.map((r) => [r.trip.id, r.people, r.amount])).toEqual([["later", 2, 15], ["oud", 1, 10]]);
  });
});
