import { Check } from "lucide-react";
import { toDateKey, todayKey } from "../../utils/date";
import { dayShort, monthShort } from "../../utils/multiDay";
import { groupPeople } from "../../utils/people";
import { useUsers } from "../../hooks/useUsers";
import type { Trip, TripDay } from "../../utils/trips";

interface TripDayPickerProps {
  trip: Trip;
  /** Every name the signed-in user can appear under in `participants`. */
  myNames: string[];
  /** Shows who went without offering to change it (a trip that's over). */
  readOnly?: boolean;
  onToggleDay: (day: TripDay) => void;
  /** Signs you up for every day you are not on yet; leaves out the button when not given. */
  onJoinAll?: () => void;
}

/**
 * "Welke dagen ga je?" — one box per day of a multi-day trip. Every upcoming
 * day carries a checkbox circle (empty, or filled once you're going) so it
 * reads as a toggle before you've ever tapped one; days that are over are the
 * only ones that fade.
 */
export function TripDayPicker({ trip, myNames, readOnly = false, onToggleDay, onJoinAll }: TripDayPickerProps) {
  const { data: users = [] } = useUsers();
  const today = todayKey();
  const isMine = (p: string) => myNames.includes(p);

  const missing = trip.days.some((d) => toDateKey(d.date) >= today && !d.ev.participants.some(isMine));

  return (
    <div className="space-y-1.5 sm:max-w-[320px]">
      {!readOnly && (
        /* From tablet width up it sits next to the question: at the far edge it floated past a two-day row of boxes. */
        <div className="flex items-center justify-between gap-3 sm:justify-start">
          <p className="text-[12.5px] font-semibold text-ink-2">Welke dagen ga je?</p>
          {onJoinAll && missing && (
            <button type="button" onClick={onJoinAll} className="hit-area shrink-0 text-[12.5px] font-semibold text-brand-text hover:underline">
              Alle dagen
            </button>
          )}
        </div>
      )}
      {/* Four days on one row, so the last one does not wrap on its own. */}
      <div className={`grid gap-2 ${trip.days.length === 4 ? "grid-cols-4" : "grid-cols-3"}`} role="group" aria-label="Jouw dagen">
        {trip.days.map((day) => {
          const { ev, date } = day;
          const isTravelDay = ev.has_con === false;
          const imGoing = ev.participants.some(isMine);
          const canToggle = !readOnly && toDateKey(date) >= today;
          const label = `${dayShort(date)} ${date.getDate()} ${monthShort(date)}`;

          const className = `relative min-w-0 rounded-xl border-1.5 px-1.5 pb-2 pt-5 text-center transition-colors ${
            imGoing ? "border-outline bg-brand-soft" : `border-line ${isTravelDay ? "bg-hatch-surface" : "bg-surface"}`
          } ${canToggle ? "hover:border-ink-3" : imGoing ? "" : "opacity-60"}`;

          const content = (
            <>
              {(canToggle || imGoing) && (
                <span
                  aria-hidden
                  className={`absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full border-1.5 ${
                    imGoing ? "border-outline bg-brand text-brand-on" : "border-ink-3 bg-surface"
                  }`}
                >
                  {imGoing && <Check size={12} strokeWidth={3} />}
                </span>
              )}
              <span className="block text-[12px] capitalize leading-none text-ink-3">{dayShort(date)}</span>
              <span className="block font-display text-[26px] font-extrabold leading-none text-ink">{date.getDate()}</span>
              <span className="mt-1 block truncate text-[12px] leading-none text-ink-2">
                {groupPeople(ev.participants ?? [], users).length} mee
              </span>
              {isTravelDay && <span className="mt-0.5 block truncate text-[11px] leading-none text-ink-3">reisdag</span>}
            </>
          );

          return canToggle ? (
            <button
              key={ev.id}
              type="button"
              onClick={() => onToggleDay(day)}
              aria-pressed={imGoing}
              aria-label={`${label}: ${imGoing ? "je gaat mee, tik om je af te melden" : "tik om je aan te melden"}`}
              className={className}
            >
              {content}
            </button>
          ) : (
            <div key={ev.id} className={className} title={ev.event_name}>
              {content}
            </div>
          );
        })}
      </div>
    </div>
  );
}
