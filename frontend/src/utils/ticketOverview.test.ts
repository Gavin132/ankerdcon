import { describe, expect, it } from "vitest";
import { defaultTicketExpenseIds, ticketOverview, tripExpenses } from "./ticketOverview";
import { buildTrips } from "./trips";
import type { CalendarEvent, Expense, TicketPoll, User } from "../types";

const user = (name: string, extra: Partial<User> = {}) => ({ id: name, name, ...extra }) as User;
const users = [user("Sam"), user("Noor", { aliases: ["noortje"] }), user("Lennys", { aliases: ["lenny"] }), user("Kim")];

const day = (id: string, participants: string[]) =>
  ({ id, multi_day_id: "t1", event_name: "DoKomi", date: "2027-07-10", participants, location: "", description: "" }) as unknown as CalendarEvent;
const trip = buildTrips([day("d1", ["Sam", "Noor", "Lennys", "Kim"])])[0];

const expense = (id: string, description: string, shares: string[]): Expense =>
  ({
    id, description, paid_by: "Sam", amount: 100, currency: "EUR", date: "2026-11-07", linked_event_id: "d1",
    shares: shares.map((participant, i) => ({ id: `${id}-${i}`, expense_id: id, participant, amount: 10, status: "pending" })),
  }) as Expense;

describe("ticketOverview", () => {
  it("splits the sign-ups into who has a ticket request and who has not", () => {
    const o = ticketOverview(trip, users, [expense("e1", "Dokomi tickets", ["Sam", "Noor"])], null);
    expect(o.has.map((r) => r.person.name)).toEqual(["Sam", "Noor"]);
    expect(o.missing.map((r) => r.person.name)).toEqual(["Kim", "Lennys"]); // the latest to join first
  });

  it("recognises a person under a former name, and not as missing", () => {
    const o = ticketOverview(trip, users, [expense("e1", "Dokomi tickets", ["lenny", "NOORTJE"])], null);
    expect(o.has.map((r) => r.person.name).sort()).toEqual(["Lennys", "Noor"]);
    expect(o.unmatched).toEqual([]);
  });

  it("is on both requests when somebody is on two", () => {
    const o = ticketOverview(trip, users, [expense("e1", "Tickets A", ["Sam"]), expense("e2", "Tickets B", ["Sam"])], null);
    expect(o.has[0].requests).toHaveLength(2);
  });

  it("lists a name on a request that nobody signed up under", () => {
    const o = ticketOverview(trip, users, [expense("e1", "Tickets", ["Sam", "Fenna"])], null);
    expect(o.unmatched.map((u) => u.name)).toEqual(["Fenna"]);
  });

  it("knows what each person picked in the vote", () => {
    const poll: Pick<TicketPoll, "options" | "votes"> = {
      options: [{ id: "o1", label: "Weekend", price: 74 }],
      votes: [{ voter: "Kim", choice: "o1" }, { voter: "Noor", choice: "unsure" }],
    } as never;
    const o = ticketOverview(trip, users, [], poll);
    const choice = (name: string) => o.missing.find((r) => r.person.name === name)?.choice;
    expect(choice("Kim")).toBe("o1");
    expect(choice("Noor")).toBe("unsure");
    expect(choice("Sam")).toBeNull();
  });

  it("without any ticket request everybody is missing", () => {
    expect(ticketOverview(trip, users, [], null).missing).toHaveLength(4);
  });
});

describe("marked by hand", () => {
  const requests = [expense("e1", "Dokomi tickets", ["Sam"])];

  it("somebody who bought their own ticket has one, without a request", () => {
    const o = ticketOverview(trip, users, requests, null, [{ user_name: "Kim", has_ticket: true }]);
    expect(o.has.map((r) => r.person.name).sort()).toEqual(["Kim", "Sam"]);
    expect(o.has.find((r) => r.person.name === "Kim")?.mark).toBe(true);
  });

  it("a mark of no ticket wins over a line on a request", () => {
    const o = ticketOverview(trip, users, requests, null, [{ user_name: "Sam", has_ticket: false }]);
    expect(o.has).toEqual([]);
    expect(o.missing.map((r) => r.person.name)).toContain("Sam");
  });

  it("finds a mark made under a former name", () => {
    const o = ticketOverview(trip, users, [], null, [{ user_name: "Lenny", has_ticket: true }]);
    expect(o.has.map((r) => r.person.name)).toEqual(["Lennys"]);
  });
});

describe("which expenses are ticket requests", () => {
  const list = [expense("e1", "Dokomi tickets weekend", []), expense("e2", "Pizza", []), expense("e3", "Kaartjes", [])];
  it("picks by the description, as a starting point", () => {
    expect(defaultTicketExpenseIds(list)).toEqual(["e1", "e3"]);
  });
  it("only looks at the expenses of the trip", () => {
    const other = { ...expense("e4", "tickets", []), linked_event_id: "x" };
    expect(tripExpenses(trip, [...list, other]).map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  });
});
