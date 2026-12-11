import { useMemo, useRef, useState } from "react";
import type L from "leaflet";
import { Car, MapPin, Users } from "lucide-react";
import { AdminPage } from "./components/AdminPage";
import { AdminPageHeader } from "./components/AdminPageHeader";
import { PlanningMap, type PlanCar } from "./components/PlanningMap";
import { AskCarsInDiscord } from "../../components/transport/AskCarsInDiscord";
import { DayChips } from "../../components/trip/DayChips";
import { Segmented } from "../../components/common/Segmented";
import { UserAvatar } from "../../components/common/UserAvatar";
import { useAdminRides, useAdminUsers, useDeletePlanPin, usePlanPins, useSetPlanPin } from "../../hooks/useAdmin";
import { useCalendar } from "../../hooks/useCalendar";
import { toast } from "../../store/toast.store";
import { buildTrips, isTripOver, tripPeople } from "../../utils/trips";
import { distanceKm, planDay, stayNote, type PlanDirection } from "../../utils/planning";
import { formatTime, countOf } from "../../utils/format";
import { isTimeOpen } from "../../utils/rides";
import { findUser } from "../../utils/people";
import { FS } from "./styles";

const DIRECTIONS = [
  { value: "Inbound" as const, label: "Heen" },
  { value: "Outbound" as const, label: "Terug" },
];

/** Admin > Planning: who needs a ride on which day, the seats there are, and a map to put the cars on. */
export function AdminPlanningPage() {
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useAdminRides();
  const { data: users = [] } = useAdminUsers();
  const { data: pins = [] } = usePlanPins();
  const setPin = useSetPlanPin();
  const deletePin = useDeletePlanPin();
  const map = useRef<L.Map>(null);

  const trips = useMemo(() => buildTrips(events), [events]);
  // The next trip that is not over yet; the last one when they all are.
  const defaultTrip = trips.find((t) => !isTripOver(t)) ?? trips[trips.length - 1];
  const [tripId, setTripId] = useState<string | null>(null);
  const trip = trips.find((t) => t.id === (tripId ?? defaultTrip?.id));
  const [dayIndex, setDayIndex] = useState(0);
  const [direction, setDirection] = useState<PlanDirection>("Inbound");

  if (!trip) {
    return (
      <AdminPage>
        <AdminPageHeader eyebrow="Planning" title="Autoplanning" subtitle="Er zijn nog geen evenementen." />
      </AdminPage>
    );
  }

  const day = Math.min(dayIndex, trip.days.length - 1);
  const plan = planDay(trip, rides, users, day, direction);
  const pinOf = new Map(pins.map((p) => [p.ride_id, p]));
  const venue = trip.locationCoords ? { lat: trip.locationCoords.latitude, lng: trip.locationCoords.longitude, label: trip.title } : null;
  const mapCars: PlanCar[] = plan.cars.flatMap((r) => {
    const pin = pinOf.get(r.id);
    return pin ? [{ rideId: r.id, label: r.driver, seats: r.total_seats, lat: pin.lat, lng: pin.lng }] : [];
  });
  const shortBy = plan.spare < 0 ? -plan.spare : 0;
  const people = tripPeople(trip, users);
  const visitors = people.map((person) => ({ person, note: stayNote(trip, person) })).filter((x) => x.note);

  function place(rideId: string) {
    // At the middle of what is on screen; the admin drags it from there.
    const c = map.current?.getCenter();
    if (!c) return;
    setPin.mutate({ rideId, lat: c.lat, lng: c.lng }, { onError: () => toast("error", "Kon de auto niet op de kaart zetten. Probeer opnieuw.") });
  }

  const tile = "card-surface flex min-w-0 flex-col gap-2.5 p-3.5";
  const number = "font-display text-[28px] font-extrabold leading-[0.95] tabular-nums text-ink";

  return (
    <AdminPage>
      <AdminPageHeader
        eyebrow="Planning"
        title="Autoplanning"
        subtitle="Wie moet er heen of terug, hoeveel plekken zijn er, en waar staan de auto's. Alleen voor jullie eigen overzicht."
      />

      <div className="space-y-3">
        <select aria-label="Evenement" className={FS} value={trip.id} onChange={(e) => { setTripId(e.target.value); setDayIndex(0); }}>
          {trips.map((t) => <option key={t.id} value={t.id}>{t.title} · {t.dateRange}</option>)}
        </select>
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Richting" options={DIRECTIONS} value={direction} onChange={setDirection} />
          {trip.days.length > 1 && (
            <div className="min-w-0 flex-1">
              <DayChips days={trip.days} value={trip.days[day].ev.id} onChange={(id) => setDayIndex(Math.max(0, trip.days.findIndex((d) => d.ev.id === id)))} />
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <div className={tile}><span className="label-quiet">{direction === "Inbound" ? "Komen aan" : "Gaan weg"}</span><span className={number}>{plan.travellers.length}</span></div>
        <div className={tile}><span className="label-quiet">Auto&apos;s</span><span className={number}>{plan.cars.length}</span></div>
        <div className={tile}><span className="label-quiet">Plekken</span><span className={number}>{plan.seats}</span></div>
        <div className={tile}>
          <span className="label-quiet">{shortBy > 0 ? "Tekort" : "Over"}</span>
          <span className={`${number} ${shortBy > 0 ? "text-bad" : "text-ok"}`}>{shortBy > 0 ? shortBy : plan.spare}</span>
        </div>
      </div>

      <PlanningMap
        ref={map}
        venue={venue}
        cars={mapCars}
        onMove={(rideId, lat, lng) => setPin.mutate({ rideId, lat, lng }, { onError: () => toast("error", "Kon de plek niet opslaan. Probeer opnieuw.") })}
      />
      <p className="text-xs text-ink-3">Zet een auto op de kaart en sleep hem naar waar hij vertrekt. De kaart wordt alleen hier getoond.</p>

      <section className="card-surface overflow-hidden">
        <p className="section-label flex items-center gap-1.5 border-b-1.5 border-line px-4 py-3"><Car size={14} /> Auto&apos;s ({plan.cars.length})</p>
        {plan.cars.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-2">Nog geen auto&apos;s {direction === "Inbound" ? "heen" : "terug"} op deze dag.</p>
        ) : (
          <ul className="divide-y divide-line">
            {plan.cars.map((r) => {
              const pin = pinOf.get(r.id);
              const away = pin && venue ? Math.round(distanceKm(pin, venue)) : null;
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                  <UserAvatar name={r.driver} className="h-8 w-8 shrink-0 text-sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{r.driver}</p>
                    <p className="truncate text-xs text-ink-2">
                      {countOf(r.passengers.length, "persoon", "personen")} van {r.total_seats} plekken · {isTimeOpen(r) ? "Tijd volgt" : formatTime(r.departure_time)}
                      {r.start_location ? ` · ${r.start_location}` : ""}{away !== null ? ` · ${away} km van het evenement` : ""}
                    </p>
                  </div>
                  <button type="button" className="btn-secondary" onClick={() => (pin ? deletePin.mutate(r.id) : place(r.id))}>
                    <MapPin size={14} /> {pin ? "Van de kaart" : "Zet op kaart"}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="card-surface overflow-hidden">
        <p className="section-label flex items-center gap-1.5 border-b-1.5 border-line px-4 py-3">
          <Users size={14} /> Nog zonder plek ({plan.withoutSeat.length})
        </p>
        {plan.withoutSeat.length === 0 ? (
          <p className="px-4 py-6 text-sm text-ink-2">{plan.travellers.length === 0 ? "Niemand reist op deze dag." : "Iedereen heeft een plek."}</p>
        ) : (
          <ul className="divide-y divide-line">
            {plan.withoutSeat.map((p) => (
              <li key={p.name} className="flex items-center gap-3 px-4 py-2.5">
                <UserAvatar name={p.name} className="h-7 w-7 shrink-0 text-xs" />
                <span className="text-sm text-ink">{p.name}</span>
                {findUser(users, p.name)?.discord_username && <span className="tag">Discord</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      {visitors.length > 0 && (
        <section className="card-surface overflow-hidden">
          <p className="section-label border-b-1.5 border-line px-4 py-3">Komt later of gaat eerder weg</p>
          <ul className="divide-y divide-line">
            {visitors.map(({ person, note }) => (
              <li key={person.name} className="flex items-center gap-3 px-4 py-2.5">
                <UserAvatar name={person.name} className="h-7 w-7 shrink-0 text-xs" />
                <span className="text-sm text-ink">{person.name}</span>
                <span className="ml-auto text-xs text-ink-2">{note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AskCarsInDiscord tripId={trip.id} />
    </AdminPage>
  );
}
