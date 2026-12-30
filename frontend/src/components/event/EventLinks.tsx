import { formatAmount, formatTicketSaleStart } from "../../utils/format";
import { safeHref } from "../../utils/validation";
import type { CalendarEvent } from "../../types";

/** Ticket prices, when the sale starts and the links of an event, inside the Info sheet. */
export function EventLinks({ event }: { event: CalendarEvent }) {
  const tickets = event.ticket_types ?? [];
  const ticketUrl = safeHref(event.ticket_url);
  const websiteUrl = safeHref(event.website);
  return (
    <div>
      <p className="section-label">Tickets</p>
      <dl className="mt-1 space-y-1.5 text-[15px]">
        {tickets.map((t, i) => (
          <div key={i} className="flex items-baseline justify-between gap-4">
            <dt className="min-w-0 text-ink-2">{t.title}</dt>
            <dd className="shrink-0 font-semibold tabular-nums text-ink">{formatAmount(t.price)}</dd>
          </div>
        ))}
        {event.ticket_sale_start && (
          <div className="flex items-baseline justify-between gap-4">
            <dt className="text-ink-2">Verkoop start</dt>
            <dd className="text-right font-semibold tabular-nums text-ink">{formatTicketSaleStart(event.ticket_sale_start)}</dd>
          </div>
        )}
      </dl>
      {(ticketUrl || websiteUrl) && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
          {ticketUrl && <a href={ticketUrl} target="_blank" rel="noopener noreferrer" className="btn-soft flex-1 px-4">Tickets kopen</a>}
          {websiteUrl && <a href={websiteUrl} target="_blank" rel="noopener noreferrer" className="btn-soft flex-1 px-4">Officiële website</a>}
        </div>
      )}
    </div>
  );
}
