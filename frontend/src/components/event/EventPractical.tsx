import type { CalendarEvent } from "../../types";

/** The practical notes of an event, inside the Info sheet: what to watch out for first, then the rest as heading and text. */
export function EventPractical({ event }: { event: CalendarEvent }) {
  const rows = [
    { label: "Parkeren", content: event.parking_info },
    { label: "Wat meenemen", content: event.what_to_bring },
    { label: "Lockers", content: event.locker_info },
  ].filter((r) => r.content);
  return (
    <>
      {event.special_instructions && (
        <div className="notice-warn px-4 py-3 text-warn">
          <p className="text-[15px] font-semibold">Let op</p>
          <p className="whitespace-pre-line text-[15px] leading-relaxed">{event.special_instructions}</p>
        </div>
      )}
      {rows.map((row) => (
        <div key={row.label}>
          <p className="section-label">{row.label}</p>
          <p className="mt-1 whitespace-pre-line text-[15px] leading-relaxed text-ink-2">{row.content}</p>
        </div>
      ))}
    </>
  );
}
