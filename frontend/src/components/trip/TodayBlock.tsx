import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BedDouble, Car, MapPin, Ticket, Utensils } from "lucide-react";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import { mapsUrl } from "../../utils/format";
import { isOwnName } from "../../utils/people";
import { rideHow } from "../../utils/transportView";
import { dayShort } from "../../utils/multiDay";
import type { TodayPlan } from "../../utils/today";
import { daysBetween, toDateKey, todayKey } from "../../utils/date";
import { visibleMeetings } from "../../utils/meetings";
import { useMeetings } from "../../hooks/useMeetings";
import { getNow } from "../../store/time.store";
import { useLocalTicketsStore } from "../../store/localTickets.store";
import { clock, PLAN_ROW, PlanRowBody } from "./PlanRow";
import { AddMeeting, MeetingRow } from "./Meetings";
import type { Trip } from "../../utils/trips";
import type { Meal, Ride } from "../../types";

/** The heading over a ride that leaves on a later day: "Morgen", or "do 24". */
function laterDay(departure: string): string {
  const date = new Date(departure.replace(" ", "T"));
  if (Number.isNaN(date.getTime())) return "Later";
  return daysBetween(todayKey(), toDateKey(date)) === 1 ? "Morgen" : `${dayShort(date)} ${date.getDate()}`;
}

/** The "P" of a parked car, like its pin on the crew map. */
function ParkingLead() {
  return (
    <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-brand font-sans text-[15px] font-extrabold text-brand-on">
      P
    </span>
  );
}

const CARD = "card-surface divide-y divide-line overflow-hidden";

/**
 * On the day itself (Hub and event page): the ticket, then everything of today in the order it happens (your ride, the
 * meeting points, your activities), then tomorrow's activities and your ride home under their day, and last what has no time: your room
 * and where the cars are parked. Hub and event page show the same block; only the Hub says which trip it is.
 */
export function TodayBlock({
  trip, plan, myNames, onShowTicket, showTrip = false,
}: {
  trip: Trip;
  plan: TodayPlan;
  myNames: string[];
  onShowTicket: () => void;
  showTrip?: boolean;
}) {
  const viewer = useIsViewer();
  const isMine = (name: string) => isOwnName(myNames, name);
  const { data: allMeetings = [] } = useMeetings(trip.id);
  const meetings = visibleMeetings(allMeetings, getNow());
  const hydrate = useLocalTicketsStore((s) => s.hydrate);
  const hasTicket = useLocalTicketsStore((s) => s.items.some((t) => t.eventId === trip.id));
  useEffect(() => void hydrate(), [hydrate]);
  const roommates = plan.room?.occupants.filter((o) => !isMine(o)) ?? [];
  // A car you are in today and nobody has said where it stands.
  const canPark = !viewer && plan.rides.some((r) => !r.is_public_transport) && plan.spots.length === 0;
  const room = plan.room ? plan.room.name || plan.room.room_number : null;

  const rideRow = (r: Ride) => (
    <Link to={routes.ride.view(r.id)} className={PLAN_ROW}>
      <PlanRowBody
        lead={(r.time_known !== false && clock(r.departure_time)) || <Car size={20} />}
        title={`${r.direction === "Inbound" ? "Heen" : "Terug"}: ${rideHow(r, isMine)}`}
        sub={r.start_location ? `Vanaf ${r.start_location}` : undefined}
      />
    </Link>
  );

  const mealRow = (m: Meal) => (
    <Link to={routes.meal.view(m.id)} className={PLAN_ROW}>
      <PlanRowBody lead={clock(m.time) || <Utensils size={20} />} title={m.meal_name} sub={m.location || undefined} />
    </Link>
  );
  // What comes after today, under its own day.
  const later = [
    ...plan.tomorrow.map((m) => ({ key: m.id, at: m.time.replace(" ", "T"), row: mealRow(m) })),
    ...(plan.rideHome ? [{ key: plan.rideHome.id, at: plan.rideHome.departure_time.replace(" ", "T"), row: rideRow(plan.rideHome) }] : []),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const laterDays = [...new Set(later.map((l) => laterDay(l.at)))];

  // One list by the clock; what has no time yet comes first, as it can be any moment.
  const items: { key: string; at: string; row: ReactNode }[] = [
    ...plan.rides.map((r) => ({ key: r.id, at: r.time_known === false ? "" : clock(r.departure_time), row: rideRow(r) })),
    ...meetings.map((m) => ({ key: m.id, at: clock(m.meet_at), row: <MeetingRow trip={trip} meeting={m} /> })),
    ...plan.meals.map((m) => ({
      key: m.id,
      at: clock(m.time),
      row: mealRow(m),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  // The Hub keeps its own small headings; on the event page they are the headings of the blocks around it.
  const heading = showTrip ? "section-label mb-1.5 truncate" : "mb-2 text-[15px] font-semibold text-ink";

  return (
    <section aria-label="Vandaag" className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onShowTicket} className="btn-primary flex-1 px-3">
          <Ticket size={16} />
          {hasTicket || viewer ? "Ticket tonen" : "Ticket toevoegen"}
        </button>
        {!viewer && (
          <Link to={routes.crew} state={{ action: "ping" }} className="btn-soft flex-1 px-3">
            <MapPin size={16} />
            Locatie delen
          </Link>
        )}
      </div>

      {(items.length > 0 || !viewer) && (
        <div>
          <h2 className={heading}>Vandaag{showTrip && ` · ${trip.title}`}</h2>
          <div className={CARD}>
            {items.map(({ key, row }) => <div key={key}>{row}</div>)}
            {!viewer && <AddMeeting trip={trip} first={meetings.length === 0} />}
          </div>
        </div>
      )}

      {laterDays.map((day) => (
        <div key={day}>
          <h2 className={heading}>{day}</h2>
          <div className={CARD}>{later.filter((l) => laterDay(l.at) === day).map(({ key, row }) => <div key={key}>{row}</div>)}</div>
        </div>
      ))}

      {(plan.room || plan.spots.length > 0 || canPark) && (
        <div>
          <h2 className={heading}>Handig</h2>
          <div className={CARD}>
            {plan.room && (
              <Link to={routes.trip.view(trip.id, "rooms")} className={PLAN_ROW}>
                <PlanRowBody
                  lead={<BedDouble size={20} />}
                  title={room ? `Jouw kamer: ${room}` : "Jouw kamer"}
                  sub={roommates.length > 0 ? `Met ${roommates.join(", ")}` : undefined}
                />
              </Link>
            )}
            {plan.spots.map((s) => {
              // Who saved the spot only matters when it was not the driver.
              const by = s.placed_by && s.placed_by !== s.driver ? ` · opgeslagen door ${isMine(s.placed_by) ? "jou" : s.placed_by}` : "";
              return (
                <a key={s.id} href={mapsUrl(`${s.lat},${s.lng}`)} target="_blank" rel="noopener noreferrer" className={PLAN_ROW}>
                  <PlanRowBody
                    lead={<ParkingLead />}
                    title={isMine(s.driver) ? "Jouw auto staat hier" : `Auto van ${s.driver}`}
                    sub={`Open in Maps${by}`}
                  />
                </a>
              );
            })}
            {canPark && (
              <Link to={routes.crew} state={{ action: "parking" }} className={PLAN_ROW}>
                <PlanRowBody lead={<ParkingLead />} title="Parkeerplek opslaan" sub="Zet waar de auto staat, dan vindt iedereen hem terug" />
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
