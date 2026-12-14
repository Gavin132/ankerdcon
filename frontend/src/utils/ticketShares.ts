import { groupPeople } from "./people";
import type { CreateExpenseShareInput, TicketPoll, User } from "../types";

export interface TicketBill {
  /** What each person who picked a ticket owes: the price of that ticket. */
  shares: CreateExpenseShareInput[];
  total: number;
  /** People who voted "weet ik nog niet": they are on no bill yet. */
  unsure: string[];
}

/** The ticket vote as a bill. One person can have voted under two names (a rename); they pay once. */
export function ticketBill(poll: TicketPoll, users: User[]): TicketBill {
  const prices = new Map(poll.options.map((o) => [o.id, Math.round(o.price * 100)]));
  const shares: CreateExpenseShareInput[] = [];
  const unsure: string[] = [];
  let cents = 0;
  for (const person of groupPeople(poll.votes.map((v) => v.voter), users)) {
    const vote = poll.votes.find((v) => person.identities.has(v.voter.toLowerCase()));
    const price = vote ? prices.get(vote.choice) : undefined;
    if (price === undefined) unsure.push(person.name);
    else if (price > 0) {
      shares.push({ participant: person.name, amount: price / 100 });
      cents += price;
    }
  }
  return { shares, total: cents / 100, unsure };
}
