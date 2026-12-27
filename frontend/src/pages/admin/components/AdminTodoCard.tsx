import { useTransportAnswers } from "../../../hooks/useRides";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { BedDouble, Car, CheckCircle2, ChevronRight, MessageSquare, Ticket } from "lucide-react";
import { routes } from "../../../config/routes";
import { useCalendar, useHotelRooms } from "../../../hooks/useCalendar";
import { useRides } from "../../../hooks/useRides";
import { useMeals } from "../../../hooks/useMeals";
import { useUsers } from "../../../hooks/useUsers";
import { useAdminFeedback } from "../../../hooks/useFeedback";
import { useTicketPoll } from "../../../hooks/useTicketPoll";
import { buildTrips, daysUntil, isTripOver, tripGaps, tripPeople, tripRoomGaps, type Trip } from "../../../utils/trips";
import { isIn } from "../../../utils/people";
import type { Meal, Ride, User } from "../../../types";

/** How many upcoming trips the card looks at: further out nobody has planned a ride yet, and that is fine. */
const TRIPS_SHOWN = 4;

const ROW = "flex min-h-11 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-sunken";

function TodoLink({ to, icon: Icon, children }: { to: string; icon: typeof Car; children: React.ReactNode }) {
  return (
    <Link to={to} className={ROW}>
      <Icon size={16} className="shrink-0 text-ink-3" />
      <span className="min-w-0 flex-1 text-sm text-ink">{children}</span>
      <ChevronRight size={16} className="shrink-0 text-ink-3" />
    </Link>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One upcoming trip: who has no ride or bed yet, and whether its ticket vote still waits for people. */
function TripTodos({ trip, rides, meals, users }: { trip: Trip; rides: Ride[]; meals: Meal[]; users: User[] }) {
  const hotelDay = trip.days.find((d) => d.ev.is_hotel)?.ev;
  const { data: rooms = [] } = useHotelRooms(hotelDay?.id ?? "", { enabled: !!hotelDay });
  const { data: poll } = useTicketPoll(trip.id);
  const { data: answers = [] } = useTransportAnswers(trip.id);

  const noRide = tripGaps(trip, rides, meals, users, answers).transport.length;
  const noRoom = hotelDay ? tripRoomGaps(trip, rooms, users).length : 0;
  const notVoted = useMemo(() => {
    if (poll?.status !== "open") return 0;
    const voters = new Set(poll.votes.map((v) => v.voter.toLowerCase()));
    return tripPeople(trip, users).filter((p) => !isIn(p, voters)).length;
  }, [poll, trip, users]);

  if (!noRide && !noRoom && !notVoted) return null;
  const days = daysUntil(trip);
  const when = days === 0 ? "nu bezig" : days === 1 ? "morgen" : `over ${days} dagen`;

  return (
    <div className="border-b border-line last:border-0">
      <p className="px-4 pt-3 text-xs font-semibold text-ink-2">
        {trip.title} <span className="font-normal text-ink-3">· {when}</span>
      </p>
      {noRide > 0 && (
        <TodoLink to={`${routes.admin.planning}?trip=${encodeURIComponent(trip.id)}`} icon={Car}>
          {plural(noRide, "persoon heeft", "mensen hebben")} nog geen rit
        </TodoLink>
      )}
      {noRoom > 0 && (
        <TodoLink to={routes.trip.view(trip.id, "rooms")} icon={BedDouble}>
          {plural(noRoom, "persoon heeft", "mensen hebben")} nog geen kamer
        </TodoLink>
      )}
      {notVoted > 0 && (
        <TodoLink to={`${routes.admin.tickets}?trip=${encodeURIComponent(trip.id)}`} icon={Ticket}>
          Ticketkeuze staat open: {plural(notVoted, "persoon heeft", "mensen hebben")} nog niet gekozen
        </TodoLink>
      )}
    </div>
  );
}

/**
 * The top of the admin dashboard: what needs somebody to act, not how many rows each table has. New feedback first,
 * then per upcoming event who still has no ride or room and an open ticket vote.
 */
export function AdminTodoCard() {
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const { data: meals = [] } = useMeals();
  const { data: users = [] } = useUsers();
  const { data: feedback = [] } = useAdminFeedback();

  const trips = useMemo(
    () => buildTrips(events).filter((t) => !isTripOver(t) && t.participants.length > 0).slice(0, TRIPS_SHOWN),
    [events],
  );
  const newFeedback = feedback.filter((f) => f.status === "new").length;

  return (
    <section className="card-surface overflow-hidden" aria-labelledby="admin-todo">
      <p id="admin-todo" className="section-label border-b-1.5 border-line px-4 py-3">Te doen</p>
      {newFeedback > 0 && (
        <div className="border-b border-line">
          <TodoLink to={routes.admin.feedback} icon={MessageSquare}>
            {plural(newFeedback, "nieuw bericht", "nieuwe berichten")} in Feedback
          </TodoLink>
        </div>
      )}
      {trips.map((trip) => (
        <TripTodos key={trip.id} trip={trip} rides={rides} meals={meals} users={users} />
      ))}
      {/* Only shown when nothing rendered between it and the title, so no trip has to report back whether it has rows. */}
      <p className="hidden items-center gap-2 px-4 py-3 text-sm text-ink-2 [#admin-todo+&]:flex">
        <CheckCircle2 size={16} className="shrink-0 text-ok" /> Niets te doen: iedereen heeft een rit en een kamer.
      </p>
    </section>
  );
}
