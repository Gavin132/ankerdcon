import { describe, expect, it } from "vitest";
import { addOrderCosts, ticketBill } from "./ticketShares";
import { groupPeople } from "./people";
import type { TicketPoll, User } from "../types";

const poll = (votes: [string, string][]) =>
  ({
    options: [{ id: "o1", label: "Weekend", price: 64.1 }, { id: "o2", label: "Zondag", price: 38.2 }],
    votes: votes.map(([voter, choice]) => ({ voter, choice })),
  }) as TicketPoll;

describe("ticketBill", () => {
  it("asks everyone the price of the ticket they picked, to the cent", () => {
    const bill = ticketBill(poll([["Sam", "o1"], ["Kim", "o2"], ["Noor", "unsure"]]), [], groupPeople(["Sam", "Kim", "Noor"], []));
    expect(bill.shares).toEqual([{ participant: "Sam", amount: 64.1 }, { participant: "Kim", amount: 38.2 }]);
    expect(bill.total).toBe(102.3);
    expect(bill.unsure).toEqual(["Noor"]);
  });

  it("counts somebody who voted under two names once", () => {
    const users = [{ name: "Sam", aliases: ["Sammie"] }] as unknown as User[];
    expect(ticketBill(poll([["Sam", "o1"], ["Sammie", "o1"]]), users, groupPeople(["Sam"], users)).shares).toHaveLength(1);
  });

  it("leaves out who signed off after voting, unless the tickets were bought already", () => {
    const votes = poll([["Sam", "o1"], ["Kim", "o2"]]);
    const going = groupPeople(["Sam"], []);
    expect(ticketBill(votes, [], going)).toMatchObject({ shares: [{ participant: "Sam" }], total: 64.1, notGoing: ["Kim"] });
    expect(ticketBill({ ...votes, status: "bought" }, [], going).shares).toHaveLength(2);
  });
});

describe("addOrderCosts", () => {
  const rows = [{ participant: "Sam", amount: 45 }, { participant: "Kim", amount: 30 }, { participant: "Noor", amount: 45 }];

  it("adds the same to everyone", () => {
    expect(addOrderCosts(rows, 9, "Sam").map((r) => r.amount)).toEqual([48, 33, 48]);
  });

  it("leaves a cent that does not divide with the payer", () => {
    expect(addOrderCosts(rows, 10, "Noor").map((r) => r.amount)).toEqual([48.33, 33.33, 48.34]);
  });

  it("changes nothing without costs", () => {
    expect(addOrderCosts(rows, 0, "Sam")).toBe(rows);
  });
});
