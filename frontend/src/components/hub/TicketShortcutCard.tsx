import { useEffect, useState } from "react";
import { ChevronRight, Ticket as TicketIcon } from "lucide-react";
import { TicketSheet } from "../trip/TripTiles";
import { buildTrip, currentTripId, isTripOver } from "../../utils/trips";
import { useLocalTicketsStore } from "../../store/localTickets.store";
import { useMyNames } from "../../hooks/useUsers";
import { useIsViewer } from "../../hooks/useIsViewer";
import type { CalendarEvent } from "../../types";

/**
 * A shortcut to "Mijn ticket" for whichever trip is current — a row in the
 * Hub's "shortcuts" card, on the Hub. It opens the ticket in a sheet over the Hub (just the member's own
 * ticket, not the ticket vote). Dynamic in the sense that its text
 * (and whether it shows at all) follows what's actually saved on this
 * device, not a fixed label: nothing to save yet nudges you to add one,
 * already having one turns it into a quick way to pull it back up.
 */
export function TicketShortcutCard({ events }: { events: CalendarEvent[] }) {
  const [open, setOpen] = useState(false);
  const hydrate = useLocalTicketsStore((s) => s.hydrate);
  const items = useLocalTicketsStore((s) => s.items);
  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const { myNames } = useMyNames();
  const viewer = useIsViewer();
  const tripId = currentTripId(events, myNames);
  const trip = tripId ? buildTrip(events, tripId) : null;
  if (!trip || isTripOver(trip)) return null;

  const count = items.filter((t) => t.eventId === trip.id).length;
  const hasTicket = count > 0;
  // Someone who can only look has nothing to save here.
  if (viewer && !hasTicket) return null;
  // No nagging about a ticket for something you are not going to.
  if (!hasTicket && !trip.participants.some((p) => myNames.includes(p))) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-sunken"
      >
        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
            hasTicket ? "pill-ok" : "pill-warn"
          }`}
        >
          <TicketIcon size={16} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-ink">
            {hasTicket ? "Ticket opgeslagen" : "Nog geen ticket opgeslagen"}
          </span>
          <span className="block truncate text-xs text-ink-3">
            {hasTicket ? `Bekijk voor ${trip.title}` : `Bewaar 'm voor ${trip.title}`}
          </span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-3" />
      </button>
      <TicketSheet open={open} onClose={() => setOpen(false)} trip={trip} mineOnly />
    </>
  );
}
