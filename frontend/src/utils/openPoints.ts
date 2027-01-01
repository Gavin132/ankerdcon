import { formatAmount } from "./format";
import { isIn, type Person } from "./people";
import { defaultTicketExpenseIds, ticketOverview, tripExpenses } from "./ticketOverview";
import { isTripOver, tripGaps, tripPeople, tripPhase, tripRoomGaps, type Trip } from "./trips";
import type { Expense, HotelRoom, Meal, OpenPoint, Ride, TicketMark, TransportAnswer, User } from "../types";

export interface OpenPointsRow {
  person: Person;
  items: OpenPoint[];
  /** What they have not paid of this event's costs, in euros. Their shares, not netted against what they are owed. */
  owes: number;
}

/**
 * Who of an event still has to arrange what: a ticket (on none of the ticket requests), a ride there or back, a room, or
 * a payment. Only what can still be done: under way only the way home and money, afterwards only money. Tickets and
 * rooms count once there is something to be on: a ticket request, a room.
 */
export function openPoints(trip: Trip, { users, rides, meals, rooms, answers, expenses, marks }: {
  users: User[];
  rides: Ride[];
  meals: Meal[];
  rooms: HotelRoom[];
  answers: TransportAnswer[];
  expenses: Expense[];
  marks: TicketMark[];
}): OpenPointsRow[] {
  const phase = tripPhase(trip);
  const costs = tripExpenses(trip, expenses);
  const ticketIds = defaultTicketExpenseIds(costs);
  const ticketed = costs.filter((e) => ticketIds.includes(e.id));
  const noTicket = new Set(
    phase === "upcoming" && (ticketed.length > 0 || marks.length > 0)
      ? ticketOverview(trip, users, ticketed, null, marks).missing.map((r) => r.person.name)
      : [],
  );
  const gaps = new Map(phase === "past" ? [] : tripGaps(trip, rides, meals, users, answers).transport.map((g) => [g.name, g.items]));
  const noRoom = new Set(phase === "upcoming" && rooms.length > 0 ? tripRoomGaps(trip, rooms, users) : []);

  return tripPeople(trip, users)
    .map((person) => {
      const is = (name: string) => isIn(person, new Set([name.toLowerCase()]));
      const owes = costs
        .filter((e) => (e.currency || "EUR") === "EUR" && !is(e.paid_by))
        .flatMap((e) => e.shares)
        .filter((s) => s.status === "pending" && is(s.participant))
        .reduce((sum, s) => sum + s.amount, 0);
      const legs = gaps.get(person.name) ?? [];
      const items: OpenPoint[] = [];
      if (noTicket.has(person.name)) items.push("ticket");
      if (phase === "upcoming" && legs.includes("Heen")) items.push("ride_there");
      if (legs.includes("Terug")) items.push("ride_back");
      if (noRoom.has(person.name)) items.push("room");
      if (owes >= 0.01) items.push("payment");
      return { person, items, owes };
    })
    .filter((row) => row.items.length > 0)
    .sort((a, b) => b.items.length - a.items.length || a.person.name.localeCompare(b.person.name, "nl"));
}

/** The events that are over and not paid off, the last one first. */
export function unpaidAfter(trips: Trip[], expenses: Expense[], users: User[]): { trip: Trip; people: number; amount: number }[] {
  return trips
    .filter(isTripOver)
    .map((trip) => {
      const rows = openPoints(trip, { users, expenses, rides: [], meals: [], rooms: [], answers: [], marks: [] }).filter((r) => r.owes >= 0.01);
      return { trip, people: rows.length, amount: rows.reduce((sum, r) => sum + r.owes, 0) };
    })
    .filter((x) => x.people > 0)
    .sort((a, b) => b.trip.days[0].date.getTime() - a.trip.days[0].date.getTime());
}

export type OpenPointsFilter = "all" | "ticket" | "ride" | "room" | "payment";

export const matchesFilter = (item: OpenPoint, filter: OpenPointsFilter): boolean =>
  filter === "all" || (filter === "ride" ? item === "ride_there" || item === "ride_back" : item === filter);

/** "Ticket, rit heen en terug, betaling" */
export function openPointsText(items: OpenPoint[]): string {
  const parts: string[] = [];
  if (items.includes("ticket")) parts.push("ticket");
  const there = items.includes("ride_there");
  const back = items.includes("ride_back");
  if (there || back) parts.push(`rit ${there && back ? "heen en terug" : there ? "heen" : "terug"}`);
  if (items.includes("room")) parts.push("kamer");
  if (items.includes("payment")) parts.push("betaling");
  return parts.join(", ").replace(/^./, (c) => c.toUpperCase());
}

export const OPEN_POINT_FILTERS: { id: OpenPointsFilter; label: string }[] = [
  { id: "all", label: "Alles" },
  { id: "ticket", label: "Ticket" },
  { id: "ride", label: "Rit" },
  { id: "room", label: "Kamer" },
  { id: "payment", label: "Betaling" },
];

/** Who misses this kind of thing, with only that among their items. */
export const peopleMissing = (rows: OpenPointsRow[], filter: OpenPointsFilter): OpenPointsRow[] =>
  rows.map((r) => ({ ...r, items: r.items.filter((i) => matchesFilter(i, filter)) })).filter((r) => r.items.length > 0);

/** "Ticket, betaling (€ 22,50)" */
export const openPointsLine = ({ items, owes }: OpenPointsRow): string =>
  `${openPointsText(items)}${items.includes("payment") ? ` (${formatAmount(owes)})` : ""}`;
