import { useState } from "react";
import { Link } from "react-router-dom";
import { CalendarRange, ChevronRight, CalendarDays } from "lucide-react";
import { useCalendar } from "../../hooks/useCalendar";
import { routes } from "../../config/routes";
import { buildTrips, tripPhase, type Trip, type TripPhase } from "../../utils/trips";
import { TripSheet } from "./TripSheet";
import { EmptyState } from "../common/EmptyState";

/** The past only grows: a few at first, then a few more per tap. */
const PAST_STEP = 5;

const PHASE_LABEL: Record<TripPhase, string | null> = { live: "Nu bezig", upcoming: null, past: null };

function TripRow({ trip, current, going, onPick }: { trip: Trip; current: boolean; going: boolean; onPick: () => void }) {
  const phase = tripPhase(trip);
  return (
    <li>
      <Link
        to={routes.trip.view(trip.id)}
        onClick={onPick}
        aria-current={current ? "page" : undefined}
        className={`flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-sunken active:bg-sunken ${current ? "bg-brand-soft" : ""}`}
      >
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-[15px] font-semibold text-ink">{trip.title}</span>
          <span className="mt-0.5 block truncate text-[13px] text-ink-2">
            {trip.dateRange}
            {trip.location ? ` · ${trip.location}` : ""}
          </span>
        </span>
        {current && <span className="shrink-0 text-[13px] font-semibold text-brand-text">Dit evenement</span>}
        {!current && PHASE_LABEL[phase] && <span className="shrink-0 rounded-full bg-brand px-2 py-0.5 text-[12px] font-semibold text-brand-on">{PHASE_LABEL[phase]}</span>}
        {going && !current && <span className="shrink-0 text-[13px] text-ink-2">Jij gaat mee</span>}
        <ChevronRight size={16} className="shrink-0 text-ink-3" />
      </Link>
    </li>
  );
}

/**
 * Every trip in one list, to jump from the trip you are looking at to another
 * one without going through the Agenda. Upcoming and current first (soonest
 * first), then the ones that are over (latest first).
 */
export function TripSwitcher({ open, onClose, currentId, myNames }: { open: boolean; onClose: () => void; currentId: string; myNames: string[] }) {
  const { data: events = [] } = useCalendar();
  const [pastCount, setPastCount] = useState(PAST_STEP);

  const trips = buildTrips(events);
  const ahead = trips.filter((t) => tripPhase(t) !== "past").sort((a, b) => a.days[0].date.getTime() - b.days[0].date.getTime());
  const past = trips.filter((t) => tripPhase(t) === "past").sort((a, b) => b.days[0].date.getTime() - a.days[0].date.getTime());
  const goingTo = (t: Trip) => t.participants.some((p) => myNames.includes(p));
  const pastShown = past.slice(0, pastCount);
  const more = Math.min(PAST_STEP, past.length - pastShown.length);

  return (
    <TripSheet open={open} onClose={onClose} title="Evenementen" short>
      {ahead.length > 0 && (
        <section>
          <p className="section-label mb-1">Nu en binnenkort</p>
          <ul className="sheet-rows -mx-5">
            {ahead.map((t) => <TripRow key={t.id} trip={t} current={t.id === currentId} going={goingTo(t)} onPick={onClose} />)}
          </ul>
        </section>
      )}
      {past.length > 0 && (
        <section className={ahead.length > 0 ? "mt-8" : ""}>
          <p className="section-label mb-1">Geweest</p>
          <ul className="sheet-rows -mx-5">
            {pastShown.map((t) => <TripRow key={t.id} trip={t} current={t.id === currentId} going={goingTo(t)} onPick={onClose} />)}
          </ul>
          {more > 0 && (
            <button type="button" onClick={() => setPastCount((n) => n + PAST_STEP)} className="btn-soft mt-3 w-full">
              Toon nog {more}
            </button>
          )}
        </section>
      )}
      {trips.length === 0 && <EmptyState compact icon={<CalendarDays size={22} />} title="Nog geen evenementen" />}
    </TripSheet>
  );
}

/** Opens the switcher; it sits under the tiles. */
export function TripSwitcherButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="btn-soft flex w-full items-center justify-center gap-2 px-4">
      <CalendarRange size={16} />
      Andere evenementen
    </button>
  );
}
