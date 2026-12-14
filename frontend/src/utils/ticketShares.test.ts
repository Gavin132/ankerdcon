import { describe, expect, it } from "vitest";
import { ticketBill } from "./ticketShares";
import type { TicketPoll, User } from "../types";

const poll = (votes: [string, string][]) =>
  ({
    options: [{ id: "o1", label: "Weekend", price: 64.1 }, { id: "o2", label: "Zondag", price: 38.2 }],
    votes: votes.map(([voter, choice]) => ({ voter, choice })),
  }) as TicketPoll;

describe("ticketBill", () => {
  it("asks everyone the price of the ticket they picked, to the cent", () => {
    const bill = ticketBill(poll([["Sam", "o1"], ["Kim", "o2"], ["Noor", "unsure"]]), []);
    expect(bill.shares).toEqual([{ participant: "Sam", amount: 64.1 }, { participant: "Kim", amount: 38.2 }]);
    expect(bill.total).toBe(102.3);
    expect(bill.unsure).toEqual(["Noor"]);
  });

  it("counts somebody who voted under two names once", () => {
    const users = [{ name: "Sam", aliases: ["Sammie"] }] as unknown as User[];
    expect(ticketBill(poll([["Sam", "o1"], ["Sammie", "o1"]]), users).shares).toHaveLength(1);
  });
});
