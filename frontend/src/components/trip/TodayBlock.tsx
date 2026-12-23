import { useEffect, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { BedDouble, Car, ChevronRight, MapPin, Ticket, Utensils } from "lucide-react";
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
import { AddMeeting, MeetingRow } from "./Meetings";
import type { Trip } from "../../utils/trips";
import type { Ride } from "../../types";

/** "07:15" of "2027-01-02 07:15:00"; empty when the stored value has no time. */
const clock = (value: string) => value.slice(11, 16);

const ROW = "flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-sunken";

function Body({ lead, title, sub }: { lead: ReactNode; title: string; sub?: string }) {
  return (
    <>
      <span className="flex w-14 shrink-0 justify-center font-display text-[20px] font-extrabold leading-none tabular-nums text-ink">{lead}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold text-ink">{title}</span>
        {sub && <span className="block truncate text-[12px] text-ink-3">{sub}</span>}
      </span>
      <ChevronRight size={16} className="shrink-0 text-ink-3" />
    </>
  );
}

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
 * meeting points, your activities), then your ride home under the day it leaves, and last what has no time: your room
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
    <Link to={routes.ride.view(r.id)} className={ROW}>
      <Body
        lead={(r.time_known !== false && clock(r.departure_time)) || <Car size={20} />}
        title={`${r.direction === "Inbound" ? "Heen" : "Terug"}: ${rideHow(r, isMine)}`}
        sub={r.start_location ? `Vanaf ${r.start_location}` : undefined}
      />
    </Link>
  );

  // One list by the clock; what has no time yet comes first, as it can be any moment.
  const items: { key: string; at: string; row: ReactNode }[] = [
    ...plan.rides.map((r) => ({ key: r.id, at: r.time_known === false ? "" : clock(r.departure_time), row: rideRow(r) })),
    ...meetings.map((m) => ({ key: m.id, at: clock(m.meet_at), row: <MeetingRow trip={trip} meeting={m} /> })),
    ...plan.meals.map((m) => ({
      key: m.id,
      at: clock(m.time),
      row: (
        <Link to={routes.meal.view(m.id)} className={ROW}>
          <Body lead={clock(m.time) || <Utensils size={20} />} title={m.meal_name} sub={m.location || undefined} />
        </Link>
      ),
    })),
  ].sort((a, b) => a.at.localeCompare(b.at));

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
          <h2 className="section-label mb-1.5 truncate">Vandaag{showTrip && ` · ${trip.title}`}</h2>
          <div className={CARD}>
            {items.map(({ key, row }) => <div key={key}>{row}</div>)}
            {!viewer && <AddMeeting trip={trip} first={meetings.length === 0} />}
          </div>
        </div>
      )}

      {plan.rideHome && (
        <div>
          <h2 className="section-label mb-1.5">{laterDay(plan.rideHome.departure_time)}</h2>
          <div className={CARD}>{rideRow(plan.rideHome)}</div>
        </div>
      )}

      {(plan.room || plan.spots.length > 0 || canPark) && (
        <div>
          <h2 className="section-label mb-1.5">Handig</h2>
          <div className={CARD}>
            {plan.room && (
              <Link to={routes.trip.view(trip.id, "rooms")} className={ROW}>
                <Body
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
                <a key={s.id} href={mapsUrl(`${s.lat},${s.lng}`)} target="_blank" rel="noopener noreferrer" className={ROW}>
                  <Body
                    lead={<ParkingLead />}
                    title={isMine(s.driver) ? "Jouw auto staat hier" : `Auto van ${s.driver}`}
                    sub={`Open in Maps${by}`}
                  />
                </a>
              );
            })}
            {canPark && (
              <Link to={routes.crew} state={{ action: "parking" }} className={ROW}>
                <Body lead={<ParkingLead />} title="Parkeerplek opslaan" sub="Zet waar de auto staat, dan vindt iedereen hem terug" />
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
