import { groupPeople, isIn, type Person } from "./people";
import type { CreateExpenseShareInput, TicketPoll, User } from "../types";

export interface TicketBill {
  /** What each person who picked a ticket owes: the price of that ticket. */
  shares: CreateExpenseShareInput[];
  total: number;
  /** People who voted "weet ik nog niet": they are on no bill yet. */
  unsure: string[];
  /** Voted, but signed off since: on no bill, unless the tickets were bought already. */
  notGoing: string[];
}

/** Who voted and is not on the trip's list (`going`): signed off since, or never signed up. */
export function votersNotGoing(poll: Pick<TicketPoll, "votes">, users: User[], going: Person[]): Person[] {
  return groupPeople(poll.votes.map((v) => v.voter), users).filter((voter) => !going.some((p) => isIn(voter, p.identities)));
}

/** The ticket vote as a bill. One person can have voted under two names (a rename); they pay once. */
export function ticketBill(poll: TicketPoll, users: User[], going: Person[]): TicketBill {
  const prices = new Map(poll.options.map((o) => [o.id, Math.round(o.price * 100)]));
  const shares: CreateExpenseShareInput[] = [];
  const unsure: string[] = [];
  const notGoing = poll.status === "bought" ? [] : votersNotGoing(poll, users, going).map((p) => p.name);
  let cents = 0;
  for (const person of groupPeople(poll.votes.map((v) => v.voter), users)) {
    if (notGoing.includes(person.name)) continue;
    const vote = poll.votes.find((v) => person.identities.has(v.voter.toLowerCase()));
    const price = vote ? prices.get(vote.choice) : undefined;
    if (price === undefined) unsure.push(person.name);
    else if (price > 0) {
      shares.push({ participant: person.name, amount: price / 100 });
      cents += price;
    }
  }
  return { shares, total: cents / 100, unsure, notGoing };
}

/**
 * Order costs on top of the ticket prices, the same for everyone, however many orders the tickets were bought in.
 * Cents that do not divide go to the payer's own share first (then to the first people), as in an equal split.
 */
export function addOrderCosts(rows: CreateExpenseShareInput[], costs: number, payer: string | undefined): CreateExpenseShareInput[] {
  const cents = Math.round(costs * 100);
  if (!(cents > 0) || rows.length === 0) return rows;
  const each = Math.floor(cents / rows.length);
  let extra = cents - each * rows.length;
  const order = rows.map((_, i) => i).sort((a, b) => Number(rows[b].participant === payer) - Number(rows[a].participant === payer));
  const added = rows.map(() => each);
  for (const i of order) if (extra-- > 0) added[i] += 1;
  return rows.map((r, i) => ({ participant: r.participant, amount: (Math.round(r.amount * 100) + added[i]) / 100 }));
}
