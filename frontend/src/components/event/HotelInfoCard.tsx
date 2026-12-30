import { ExternalLink } from "lucide-react";
import { formatDateRange } from "../../utils/multiDay";
import type { Trip } from "../../utils/trips";
import type { CalendarEvent } from "../../types";

/** The nights of the stay as a range, "di 17 – do 19 nov": the hotel days, or the whole trip when none is marked. */
export function stayRange(trip: Trip): string {
  const stay = trip.days.filter((d) => d.ev.is_hotel);
  return formatDateRange((stay.length > 0 ? stay : trip.days).map((d) => d.date));
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="py-3 first:pt-0 last:pb-0">
      <dt className="section-label">{label}</dt>
      <dd className="mt-1">{children}</dd>
    </div>
  );
}

/**
 * The hotel's address, above the rooms in Event › Hotel. The dates of the stay are the sheet's subtitle, and who
 * arrives late or leaves early is in Event › Info.
 */
export function HotelAddress({ event }: { event: CalendarEvent }) {
  const location = event.hotel_location || event.location;
  if (!location) return null;

  return (
    // The sheet is already called "Hotel", so this is just the facts: no card of its own.
    <dl>
      <Row label="Adres">
        <a
          href={`https://maps.google.com/?q=${encodeURIComponent(location)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="hit-area inline-flex items-center gap-1.5 text-sm leading-relaxed text-brand-text hover:underline"
        >
          {location}
          <ExternalLink size={12} className="shrink-0" />
        </a>
      </Row>
    </dl>
  );
}

/** What to say at the desk: one person booked for everybody, and the rooms are under that name. */
export function HotelBooking({ event }: { event: CalendarEvent }) {
  if (!event.hotel_booking_name) return null;
  return (
    <dl>
      <Row label="Geboekt op naam van">
        <p className="break-words text-sm font-semibold leading-relaxed text-ink">{event.hotel_booking_name}</p>
      </Row>
    </dl>
  );
}

/** The hotel's own notes (check-in and check-out times, breakfast…), straight under the address: it is what people
 * open the sheet for on arrival, and below the rooms it was the last thing on the page. */
export function HotelNotes({ event }: { event: CalendarEvent }) {
  if (!event.hotel_info) return null;

  return (
    <dl>
      <Row label="Info">
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{event.hotel_info}</p>
      </Row>
    </dl>
  );
}
