import { useQueries } from "@tanstack/react-query";
import { Ticket } from "lucide-react";
import { getTicketPoll } from "../../services/ticketPolls.service";
import { QUERY_KEYS, STALE_TIME } from "../../constants";
import { buildTrips, isTripOver, tripIdForEvent, tripPeople, type Trip } from "../../utils/trips";
import { ticketBill, type TicketBill } from "../../utils/ticketShares";
import type { CalendarEvent, User } from "../../types";

interface Props {
  events: CalendarEvent[];
  users: User[];
  /** The event day the expense is linked to: its vote is offered even when the trip is over. */
  eventId: string | undefined;
  onImport: (trip: Trip, bill: TicketBill, buyer: string | null) => void;
}

/** One button per ticket vote that can be turned into a bill, so nobody has to be typed in by hand. */
export function TicketImport({ events, users, eventId, onImport }: Props) {
  const linked = eventId ? tripIdForEvent(events, eventId) : null;
  const trips = buildTrips(events).filter((t) => t.id === linked || !isTripOver(t));
  const polls = useQueries({
    queries: trips.map((t) => ({ queryKey: QUERY_KEYS.ticketPoll(t.id), queryFn: () => getTicketPoll(t.id), staleTime: STALE_TIME })),
  });
  const bills = trips.flatMap((trip, i) => {
    const poll = polls[i]?.data;
    if (!poll) return [];
    const bill = ticketBill(poll, users, tripPeople(trip, users));
    return bill.shares.length > 0 ? [{ trip, bill, buyer: poll.buyer }] : [];
  });
  if (bills.length === 0) return null;

  return (
    <div className="space-y-2">
      {bills.map(({ trip, bill, buyer }) => (
        <div key={trip.id}>
          <button type="button" onClick={() => onImport(trip, bill, buyer)} className="hit-area flex max-w-full items-center gap-1.5 text-[12.5px] font-semibold text-brand-text hover:underline">
            <Ticket size={14} className="shrink-0" />
            <span className="truncate">Tickets {trip.title} invullen ({bill.shares.length})</span>
          </button>
          {bill.unsure.length > 0 && (
            <p className="field-hint">Weet het nog niet, dus niet meegeteld: {bill.unsure.join(", ")}.</p>
          )}
          {bill.notGoing.length > 0 && (
            <p className="field-hint">Stemde wel maar is niet aangemeld, dus niet meegeteld: {bill.notGoing.join(", ")}.</p>
          )}
        </div>
      ))}
    </div>
  );
}
