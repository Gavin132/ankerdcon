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
import { getNow } from "../../store/time.store";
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

/** On the day itself, above the tiles: your ride, parked car, room and activities, and the two things done on the spot. */
export function TodayBlock({
  trip, plan, myNames, onShowTicket, onOpenTrip,
}: {
  trip: Trip;
  plan: TodayPlan;
  myNames: string[];
  onShowTicket: () => void;
  /** On the Hub, away from the event's own page: a line that names the event and goes there. */
  onOpenTrip?: () => void;
}) {
  const viewer = useIsViewer();
  const isMine = (name: string) => isOwnName(myNames, name);
  const roommates = plan.room?.occupants.filter((o) => !isMine(o)) ?? [];
  const now = getNow();
  // A car you are in today and nobody has said where it stands.
  const canPark = !viewer && plan.rides.some((r) => !r.is_public_transport) && plan.spots.length === 0;
  const rows = plan.rides.length + plan.spots.length + (plan.room ? 1 : 0) + plan.meals.length + (canPark ? 1 : 0);

  return (
    <section aria-label="Vandaag" className="space-y-2">
      <h2 className="font-display text-[22px] font-extrabold uppercase leading-none text-ink">
        Vandaag <span className="font-sans text-[12px] font-medium normal-case text-ink-3">{dayShort(now)} {now.getDate()}</span>
      </h2>
      {onOpenTrip && (
        <button type="button" onClick={onOpenTrip} className="hit-area flex max-w-full items-center gap-1 rounded-lg text-[13px] font-semibold text-brand-text">
          <span className="truncate">{trip.title}</span>
          <ChevronRight size={16} className="shrink-0" />
        </button>
      )}

      {rows > 0 && (
        <ul className="card-surface divide-y divide-line overflow-hidden">
          {plan.rides.map((r) => (
            <li key={r.id}>
              <Link to={routes.ride.view(r.id)} className={ROW}>
                <Body
                  lead={(r.time_known !== false && clock(r.departure_time)) || <Car size={20} />}
                  title={`${r.direction === "Inbound" ? "Heen" : "Terug"}: ${rideHow(r, isMine)}`}
                  sub={r.start_location ? `Vanaf ${r.start_location}` : undefined}
                />
              </Link>
            </li>
          ))}
          {plan.spots.map((s) => (
            <li key={s.id}>
              <a href={mapsUrl(`${s.lat},${s.lng}`)} target="_blank" rel="noopener noreferrer" className={ROW}>
                <Body lead={<MapPin size={20} />} title={`Geparkeerd: auto van ${s.driver}`} sub={`Opgeslagen door ${s.placed_by} · open in Maps`} />
              </a>
            </li>
          ))}
          {canPark && (
            <li>
              <Link to={routes.crew} state={{ action: "parking" }} className={ROW}>
                <Body lead={<Car size={20} />} title="Parkeerplek opslaan" sub="Zet waar de auto staat, dan vindt iedereen hem terug" />
              </Link>
            </li>
          )}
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
        </ul>
      )}

      <Meetings trip={trip} />

      <div className="flex gap-2">
        <button type="button" onClick={onShowTicket} className="btn-primary flex-1 px-3">
          <Ticket size={16} />
          Ticket tonen
        </button>
        {!viewer && (
          <Link to={routes.crew} state={{ action: "ping" }} className="btn-soft flex-1 px-3">
            <MapPin size={16} />
            Locatie pingen
          </Link>
        )}
      </div>
    </section>
  );
}
