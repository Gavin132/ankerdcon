import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { BedDouble, Car, ChevronRight, MapPin, Ticket, Utensils } from "lucide-react";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import { mapsUrl } from "../../utils/format";
import { isOwnName } from "../../utils/people";
import { rideHow } from "../../utils/transportView";
import { dayShort } from "../../utils/multiDay";
import type { TodayPlan } from "../../utils/today";
import { Meetings } from "./Meetings";
import type { Trip } from "../../utils/trips";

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

/** "Vanaf Utrecht Centraal", and for a ride on another day than today which day: "do 24 · Vanaf …". */
function rideSub(r: { departure_time: string; start_location?: string | null }, otherDay: boolean): string | undefined {
  const from = r.start_location ? `Vanaf ${r.start_location}` : undefined;
  if (!otherDay) return from;
  const date = new Date(r.departure_time.replace(" ", "T"));
  const day = Number.isNaN(date.getTime()) ? "" : `${dayShort(date)} ${date.getDate()}`;
  return [day, from].filter(Boolean).join(" · ") || undefined;
}

/** The "P" of a parked car, like its pin on the crew map. */
function ParkingLead() {
  return (
    <span aria-hidden className="flex h-7 w-7 items-center justify-center rounded-full bg-brand font-sans text-[15px] font-extrabold text-brand-on">
      P
    </span>
  );
}

/**
 * On the day itself (Hub and event page), in the order it is needed at the gate: the ticket, your ride, the meeting
 * point, then your room, the activities and where the cars are parked. Hub and event page show the same block in
 * the same order. No heading: what is in it says well enough that it is about today.
 */
export function TodayBlock({
  trip, plan, myNames, onShowTicket,
}: {
  trip: Trip;
  plan: TodayPlan;
  myNames: string[];
  onShowTicket: () => void;
}) {
  const viewer = useIsViewer();
  const isMine = (name: string) => isOwnName(myNames, name);
  const roommates = plan.room?.occupants.filter((o) => !isMine(o)) ?? [];
  // A car you are in today and nobody has said where it stands.
  const canPark = !viewer && plan.rides.some((r) => !r.is_public_transport) && plan.spots.length === 0;
  const later = plan.spots.length + (plan.room ? 1 : 0) + plan.meals.length + (canPark ? 1 : 0);

  const actions = (
    <div className="flex gap-2">
      <button type="button" onClick={onShowTicket} className="btn-primary flex-1 px-3">
        <Ticket size={16} />
        Ticket tonen
      </button>
      {!viewer && (
        <Link to={routes.crew} state={{ action: "ping" }} className="btn-soft flex-1 px-3">
          <MapPin size={16} />
          Locatie delen
        </Link>
      )}
    </div>
  );

  return (
    <section aria-label="Vandaag" className="space-y-2">
      {actions}

      {(plan.rides.length > 0 || plan.rideHome) && (
        <ul className="card-surface divide-y divide-line overflow-hidden">
          {[...plan.rides, ...(plan.rideHome ? [plan.rideHome] : [])].map((r) => (
            <li key={r.id}>
              <Link to={routes.ride.view(r.id)} className={ROW}>
                <Body
                  lead={(r.time_known !== false && clock(r.departure_time)) || <Car size={20} />}
                  title={`${r.direction === "Inbound" ? "Heen" : "Terug"}: ${rideHow(r, isMine)}`}
                  sub={rideSub(r, r.id === plan.rideHome?.id)}
                />
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Meetings trip={trip} />

      {later > 0 && (
        <ul className="card-surface divide-y divide-line overflow-hidden">
          {plan.room && (
            <li>
              <Link to={routes.trip.view(trip.id, "rooms")} className={ROW}>
                <Body
                  // Only a short number fits in front; a name or a long one goes in the title.
                  lead={(plan.room.room_number ?? "").length > 0 && (plan.room.room_number ?? "").length <= 4 ? plan.room.room_number : <BedDouble size={20} />}
                  title={plan.room.name || (plan.room.room_number ?? "").length > 4 ? `Jouw kamer: ${plan.room.name || plan.room.room_number}` : "Jouw kamer"}
                  sub={roommates.length > 0 ? `Met ${roommates.join(", ")}` : undefined}
                />
              </Link>
            </li>
          )}
          {plan.meals.map((m) => (
            <li key={m.id}>
              <Link to={routes.meal.view(m.id)} className={ROW}>
                <Body lead={clock(m.time) || <Utensils size={20} />} title={m.meal_name} sub={m.location || undefined} />
              </Link>
            </li>
          ))}
          {plan.spots.map((s) => {
            // Who saved the spot only matters when it was not the driver.
            const by = s.placed_by && s.placed_by !== s.driver ? ` · opgeslagen door ${isMine(s.placed_by) ? "jou" : s.placed_by}` : "";
            return (
              <li key={s.id}>
                <a href={mapsUrl(`${s.lat},${s.lng}`)} target="_blank" rel="noopener noreferrer" className={ROW}>
                  <Body
                    lead={<ParkingLead />}
                    title={isMine(s.driver) ? "Jouw auto staat hier" : `Auto van ${s.driver}`}
                    sub={`Open in Maps${by}`}
                  />
                </a>
              </li>
            );
          })}
          {canPark && (
            <li>
              <Link to={routes.crew} state={{ action: "parking" }} className={ROW}>
                <Body lead={<ParkingLead />} title="Parkeerplek opslaan" sub="Zet waar de auto staat, dan vindt iedereen hem terug" />
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
