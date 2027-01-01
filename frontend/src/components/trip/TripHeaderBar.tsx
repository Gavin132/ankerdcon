import { ChevronDown, Ticket } from "lucide-react";
import { daysBetween, toDateKey } from "../../utils/date";
import { countOf } from "../../utils/format";
import { dayShort } from "../../utils/multiDay";
import { useIsViewer } from "../../hooks/useIsViewer";
import { tripImage, tripPeople, tripTodayKey, type Trip, type TripPhase } from "../../utils/trips";
import type { User } from "../../types";

interface Props {
  trip: Trip;
  phase: TripPhase;
  users: User[];
  myNames: string[];
  onExpand: () => void;
}

/** The event page's card folded to one line: which trip, when, and how many go. Tapping it opens the card. */
export function TripHeaderBar({ trip, phase, users, myNames, onExpand }: Props) {
  const viewer = useIsViewer();
  const image = tripImage(trip);
  const today = tripTodayKey(trip.days);
  const until = daysBetween(today, toDateKey(trip.days[0].date));
  const mine = trip.days.filter((d) => d.ev.participants.some((p) => myNames.includes(p)));
  // Whether you are going, and on which days: the days themselves are chosen in the opened card.
  const myDays =
    mine.length === 0 ? null
    : trip.days.length === 1 ? (phase === "past" ? "Je was erbij" : "Je gaat mee")
    : `${phase === "past" ? "Jij was er" : "Jij gaat"}: ${mine.length === trip.days.length ? "alle dagen" : mine.map((d) => dayShort(d.date)).join(", ")}`;
  const dayNumber = trip.days.findIndex((d) => toDateKey(d.date) === today) + 1;
  const when =
    phase === "past" ? "Geweest"
    : phase === "live" ? (trip.days.length > 1 && dayNumber > 0 ? `Nu bezig, dag ${dayNumber} van ${trip.days.length}` : "Nu bezig")
    : until === 1 ? "Morgen" : `Over ${until} dagen`;

  return (
    <button
      type="button"
      onClick={onExpand}
      aria-expanded={false}
      className="flex w-full items-center gap-3 rounded-2xl border-2 border-outline bg-surface p-2 text-left"
    >
      <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-hero text-hero-ink/40">
        {image ? <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" /> : <Ticket size={22} />}
      </span>
      <span className="min-w-0 flex-1">
        <h1 className="font-display text-[22px] font-black uppercase leading-[0.95] text-ink [text-wrap:balance]">{trip.title}</h1>
        <span className="mt-1 block text-[12px] text-ink-2">
          {phase === "live" ? when : `${trip.dateRange} · ${when}`}
        </span>
        <span className="block text-[12px] text-ink-3">
          {phase === "past" ? countOf(tripPeople(trip, users).length, "was erbij", "waren erbij") : countOf(tripPeople(trip, users).length, "gaat mee", "gaan mee")}
        </span>
        {myDays && (
          <span className="mt-0.5 block text-[12.5px] font-semibold text-ink">
            {myDays}
            {phase !== "past" && !viewer && <span className="text-brand-text"> · Wijzigen</span>}
          </span>
        )}
      </span>
      <ChevronDown size={20} className="mr-1 shrink-0 text-ink-2" aria-label="Meer over dit evenement" />
    </button>
  );
}
