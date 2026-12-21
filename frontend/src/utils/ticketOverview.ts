import { isIn, type Person } from "./people";
import { tallyTicketPoll, ticketChoiceOf } from "./ticketPoll";
import { tripPeople, type Trip } from "./trips";
import type { Expense, ExpenseShare, TicketPoll, User } from "../types";

/** A payment request a person is on, with their line of it. */
export interface TicketRequest {
  expense: Expense;
  share: ExpenseShare;
}

export interface TicketRow {
  person: Person;
  /** 1 for the first person who signed up, in the order the trip lists them: the highest numbers joined last. */
  joined: number;
  /** What they picked in the ticket vote (an option id, or "unsure"), null when they have not voted or there is no vote. */
  choice: string | null;
  requests: TicketRequest[];
}

export interface TicketOverview {
  /** Signed up and on at least one of the ticket requests. */
  has: TicketRow[];
  /** Signed up and on none of them, the latest to join first. */
  missing: TicketRow[];
  /** On a ticket request under a name that matches nobody signed up (a typo, a rename, somebody who left). */
  unmatched: { name: string; request: TicketRequest }[];
}

/** The expenses that look like ticket requests: "Dokomi tickets weekend", "Kaartjes HMIA". An admin can change the pick. */
export function defaultTicketExpenseIds(expenses: Expense[]): string[] {
  return expenses.filter((e) => /ticket|kaart|toegang|entree/i.test(e.description)).map((e) => e.id);
}

/** The expenses of a trip: linked to one of its days. */
export function tripExpenses(trip: Trip, expenses: Expense[]): Expense[] {
  return expenses.filter((e) => !!e.linked_event_id && trip.eventIds.includes(e.linked_event_id));
}

/**
 * Who of the trip's sign-ups has a ticket, judged only by the payment requests in `ticketExpenses`: a person has one
 * when they have a line on any of them. Names are compared as people (a rename, a Discord username, a former name),
 * so somebody is not "missing" because the request has an older name of theirs.
 */
export function ticketOverview(
  trip: Trip,
  users: User[],
  ticketExpenses: Expense[],
  poll: Pick<TicketPoll, "options" | "votes"> | null,
): TicketOverview {
  const people = tripPeople(trip, users);
  const tally = poll ? tallyTicketPoll(poll, users) : null;

  const rows: TicketRow[] = people.map((person, i) => ({
    person,
    joined: i + 1,
    choice: tally ? ticketChoiceOf(tally, person) : null,
    requests: [],
  }));

  const unmatched: TicketOverview["unmatched"] = [];
  for (const expense of ticketExpenses) {
    for (const share of expense.shares) {
      const name = share.participant.toLowerCase();
      const row = rows.find((r) => isIn(r.person, new Set([name])));
      if (row) row.requests.push({ expense, share });
      // Somebody on the request who is no member and not signed up; shown so a typo does not hide a missing ticket.
      else if (!unmatched.some((u) => u.name === share.participant && u.request.expense.id === expense.id)) {
        unmatched.push({ name: share.participant, request: { expense, share } });
      }
    }
  }

  return {
    has: rows.filter((r) => r.requests.length > 0),
    missing: rows.filter((r) => r.requests.length === 0).sort((a, b) => b.joined - a.joined),
    unmatched,
  };
}
