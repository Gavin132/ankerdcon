import { useState } from "react";
import { Link } from "react-router-dom";
import { Check, MapPin } from "lucide-react";
import { format } from "date-fns";
import { nl } from "date-fns/locale";
import { TripDayPicker } from "../trip/TripDayPicker";
import { TripSheet } from "../trip/TripSheet";
import { daysBetween, toDateKey, todayKey } from "../../utils/date";
import { dayShort } from "../../utils/multiDay";
import { tripPeople, type Trip, type TripDay } from "../../utils/trips";
import { routes } from "../../config/routes";
import { getNow } from "../../store/time.store";
import type { User } from "../../types";

interface Props {
  /** Trips that are not over yet, the next one first. */
  trips: Trip[];
  users: User[];
  /** Every name the signed-in user can appear under in `participants`. */
  myNames: string[];
  onJoin: (trip: Trip) => void;
  onToggleDay: (trip: Trip, day: TripDay) => void;
}

/** "December", with the year once it is not this one. */
function monthOf(trip: Trip): string {
  const date = trip.days[0].date;
  return format(date, date.getFullYear() === getNow().getFullYear() ? "LLLL" : "LLLL yyyy", { locale: nl });
}

function countdown(trip: Trip): string {
  const days = daysBetween(todayKey(), toDateKey(trip.days[0].date));
  return days <= 0 ? "Nu bezig" : days === 1 ? "Morgen" : `Over ${days} dagen`;
}

/**
 * Agenda › what is coming, as a list by month: one row per trip, so several fit on a phone screen. The big card of a trip
 * is on the Hub and the event page; a row opens the latter. Signing up happens here, signing off on the event page.
 */
export function UpcomingList({ trips, users, myNames, onJoin, onToggleDay }: Props) {
  // A trip of several days asks which days, so nobody is signed up for days they never chose.
  const [pickingId, setPickingId] = useState<string | null>(null);
  const picking = trips.find((t) => t.id === pickingId) ?? null;
  const isMine = (p: string) => myNames.includes(p);
  const pickedAny = !!picking && picking.days.some((d) => d.ev.participants.some(isMine));
  const months = [...new Set(trips.map(monthOf))];

  return (
    <div className="space-y-5">
      {months.map((month) => (
        <section key={month} aria-label={month}>
          <h2 className="section-label mb-2 capitalize">{month}</h2>
          <ul className="card-surface divide-y divide-line overflow-hidden">
            {trips.filter((t) => monthOf(t) === month).map((trip) => {
              const myDays = trip.days.filter((d) => d.ev.participants.some(isMine)).length;
              const first = trip.days[0].date;
              const last = trip.days[trip.days.length - 1].date;
              return (
                <li key={trip.id} className="flex items-center gap-3 pr-3">
                  <Link to={routes.trip.view(trip.id)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-3 hover:bg-sunken">
                    <span className="flex w-14 shrink-0 flex-col items-center text-center">
                      <span className="font-display text-[22px] font-extrabold leading-none tabular-nums text-ink">
                        {trip.days.length === 1 ? first.getDate() : `${first.getDate()}–${last.getDate()}`}
                      </span>
                      <span className="mt-1 text-[12px] uppercase text-ink-3">
                        {trip.days.length === 1 ? dayShort(first) : `${dayShort(first)}–${dayShort(last)}`}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold leading-snug text-ink [text-wrap:balance]">{trip.title}</span>
                      {trip.location && (
                        <span className="mt-0.5 flex min-w-0 items-center gap-1 text-[12px] text-ink-3">
                          <MapPin size={12} className="shrink-0" />
                          <span className="truncate">{trip.location}</span>
                        </span>
                      )}
                      <span className="mt-0.5 block text-[12px] text-ink-3">
                        {countdown(trip)} · {tripPeople(trip, users).length} mee
                      </span>
                    </span>
                  </Link>
                  {myDays > 0 ? (
                    <span className="pill pill-ok shrink-0 gap-1">
                      <Check size={12} />
                      {myDays < trip.days.length ? `${myDays}/${trip.days.length} dagen` : "Je gaat"}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        // Like on the event page: every day, and then you take off the ones you are not there.
                        onJoin(trip);
                        if (trip.days.length > 1) setPickingId(trip.id);
                      }}
                      aria-label={`Ik ga mee naar ${trip.title}`}
                      className="btn-primary shrink-0 px-3"
                    >
                      Ik ga mee
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      <TripSheet
        open={!!picking}
        onClose={() => setPickingId(null)}
        title={pickedAny ? "Je gaat mee" : "Aanmelden"}
        subtitle={picking?.title}
        footer={
          <>
            <p className="mb-2 text-center text-xs text-ink-3">{pickedAny ? "Een dag niet? Tik erop om die weg te halen." : "Je bent nog niet aangemeld. Tik de dagen aan waarop je gaat."}</p>
            <button type="button" onClick={() => setPickingId(null)} className={`${pickedAny ? "btn-primary" : "btn-tonal"} w-full px-4`}>
              {pickedAny ? "Klaar" : "Toch niet aanmelden"}
            </button>
          </>
        }
      >
        {picking && (
          <TripDayPicker
            trip={picking}
            myNames={myNames}
            onToggleDay={(day) => onToggleDay(picking, day)}
            onJoinAll={() => onJoin(picking)}
          />
        )}
      </TripSheet>
    </div>
  );
}
