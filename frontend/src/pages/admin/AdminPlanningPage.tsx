import { useMemo, useRef, useState } from "react";
import type L from "leaflet";
import { Car, MapPin, Trash2, Users, X } from "lucide-react";
import { AdminPage } from "./components/AdminPage";
import { AdminPageHeader } from "./components/AdminPageHeader";
import { PlanningMap, type PlanCar } from "./components/PlanningMap";
import { CarCallSheet } from "./components/CarCallSheet";
import { DayChips } from "../../components/trip/DayChips";
import { Segmented } from "../../components/common/Segmented";
import { UserAvatar } from "../../components/common/UserAvatar";
import { useAdminUsers, useDeletePlanPin, usePlanPins, useSetPlanPin } from "../../hooks/useAdmin";
import { useClaimSeat, useDeleteRide, useLeaveSeat, useRides } from "../../hooks/useRides";
import { ConfirmInline } from "./components/ConfirmInline";
import { RegisterCarFor } from "./components/RegisterCarFor";
import { useCalendar } from "../../hooks/useCalendar";
import { useAskedTrip } from "../../hooks/useAskedTrip";
import { useStoredState } from "../../hooks/useStoredState";
import { toast, toastUndo } from "../../store/toast.store";
import { buildTrips, isTripOver, tripPeople } from "../../utils/trips";
import { distanceKm, planDay, stayNote, type PlanDirection } from "../../utils/planning";
import { touchMap } from "../../utils/mapGestures";
import { useTransportAnswers } from "../../hooks/useRides";
import { formatTime, countOf } from "../../utils/format";
import { isTimeOpen } from "../../utils/rides";
import { findUser } from "../../utils/people";
import type { Ride } from "../../types";
import { FS } from "./styles";

const DIRECTIONS = [
  { value: "Inbound" as const, label: "Heen" },
  { value: "Outbound" as const, label: "Terug" },
];

interface PlanView {
  tripId: string | null;
  dayIndex: number;
  direction: PlanDirection;
}
const isPlanView = (v: unknown): v is PlanView => {
  const o = v as PlanView | null;
  return !!o && typeof o === "object" && (o.tripId === null || typeof o.tripId === "string") && Number.isInteger(o.dayIndex) && (o.direction === "Inbound" || o.direction === "Outbound");
};

/** Admin > Planning: who needs a ride on which day, the seats there are, and a map to put the cars on. */
export function AdminPlanningPage() {
  const { data: events = [] } = useCalendar();
  // The ride list the rest of the app uses, so putting somebody in a car shows at once and stays in step.
  const { data: rides = [] } = useRides();
  const claim = useClaimSeat();
  const leave = useLeaveSeat();
  const remove = useDeleteRide();
  // The ride whose car is about to be removed, waiting for the yes.
  const [removing, setRemoving] = useState<string | null>(null);
  const { data: users = [] } = useAdminUsers();
  const { data: pins = [] } = usePlanPins();
  const setPin = useSetPlanPin();
  const deletePin = useDeletePlanPin();
  const map = useRef<L.Map>(null);
  const mapBox = useRef<HTMLDivElement>(null);

  // Only what is still to come: there is nothing to plan for a trip that is over.
  const trips = useMemo(() => buildTrips(events).filter((t) => !isTripOver(t)), [events]);
  const defaultTrip = trips[0];
  // The filters survive a reload of the tab; a trip that is gone falls back to the default one.
  const [view, setView] = useStoredState<PlanView>("ankerd:planning", { tripId: null, dayIndex: 0, direction: "Inbound" }, isPlanView);
  const { tripId, dayIndex, direction } = view;
  const [carCall, setCarCall] = useState(false);
  const trip = trips.find((t) => t.id === (tripId ?? defaultTrip?.id)) ?? defaultTrip;
  const setTripId = (id: string) => setView({ tripId: id, dayIndex: 0, direction: "Inbound" });
  useAskedTrip(setTripId);
  // The first day is for arriving; on the days after it the question is who goes home.
  const setDayIndex = (i: number) => setView({ ...view, dayIndex: i, direction: i === 0 ? "Inbound" : "Outbound" });
  const setDirection = (d: PlanDirection) => setView({ ...view, direction: d });
  const { data: answers = [] } = useTransportAnswers(trip?.id ?? "");

  if (!trip) {
    return (
      <AdminPage>
        <AdminPageHeader eyebrow="Planning" title="Autoplanning" subtitle="Er zijn geen komende evenementen." />
      </AdminPage>
    );
  }

  const day = Math.min(dayIndex, trip.days.length - 1);
  const plan = planDay(trip, rides, users, day, direction, answers);
  const pinOf = new Map(pins.map((p) => [p.ride_id, p]));
  const venue = trip.locationCoords ? { lat: trip.locationCoords.latitude, lng: trip.locationCoords.longitude, label: trip.title } : null;
  const mapCars: PlanCar[] = plan.cars.flatMap((r) => {
    const pin = pinOf.get(r.id);
    return pin ? [{ rideId: r.id, label: r.driver, seats: r.total_seats, lat: pin.lat, lng: pin.lng }] : [];
  });
  const shortBy = plan.spare < 0 ? -plan.spare : 0;
  const people = tripPeople(trip, users);
  const visitors = people.map((person) => ({ person, note: stayNote(trip, person) })).filter((x) => x.note);

  const carsWithRoom = plan.cars.filter((r) => r.passengers.length < r.total_seats);
  const failed = (text: string) => ({ onError: (e: unknown) => toast("error", e instanceof Error && e.message ? e.message : text) });
  const putIn = (rideId: string, name: string) => claim.mutate({ id: rideId, payload: { user_name: name } }, failed("Kon niemand in de auto zetten. Probeer opnieuw."));
  const nameOf = (stored: string) => findUser(users, stored)?.name ?? stored;
  const takeOut = (ride: Ride, name: string) =>
    leave.mutate({ id: ride.id, payload: { user_name: name } }, {
      ...failed("Kon niet uit de auto halen. Probeer opnieuw."),
      onSuccess: () => toastUndo(`${nameOf(name)} zit niet meer bij ${nameOf(ride.driver)} in de auto.`, () => putIn(ride.id, name)),
    });

  /** Every ride of this driver's car on the trip: somebody who does not come after all drives neither way. */
  const carOf = (driver: string) =>
    rides.filter((r) => r.vehicle_type === "Car" && r.direction !== "Restaurant" && trip.eventIds.includes(r.linked_event_id ?? "") && nameOf(r.driver) === nameOf(driver));
  const removeQuestion = (driver: string) => {
    const riders = [...new Set(carOf(driver).flatMap((r) => r.passengers).map(nameOf))].filter((n) => n !== nameOf(driver));
    const lost = riders.length === 0 ? "" : ` ${riders.join(", ")} ${riders.length === 1 ? "verliest zijn" : "verliezen hun"} plek.`;
    return `Auto van ${driver} weghalen, heen en terug?${lost}`;
  };

  async function removeCar(driver: string) {
    try {
      for (const ride of carOf(driver)) await remove.mutateAsync(ride.id);
      toast("success", `De auto van ${driver} is weggehaald.`);
      setRemoving(null);
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Kon de auto niet weghalen. Probeer opnieuw.");
    }
  }

  function place(rideId: string) {
    // At the middle of what is on screen; the admin drags it from there.
    const c = map.current?.getCenter();
    if (!c) return;
    mapBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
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
        <select aria-label="Evenement" className={FS} value={trip.id} onChange={(e) => setTripId(e.target.value)}>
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
        <div className={tile}><span className="label-quiet">{direction === "Inbound" ? "Komen aan" : "Vertrekken"}</span><span className={number}>{plan.travellers.length}</span></div>
        <div className={tile}>
          <span className="label-quiet">Auto&apos;s</span>
          <span className={number}>{plan.there}</span>
          {plan.leaving > 0 && plan.leaving < plan.there && <span className="text-xs text-ink-2">{plan.leaving} naar huis vandaag</span>}
        </div>
        <div className={tile}><span className="label-quiet">Plekken</span><span className={number}>{plan.seats}</span></div>
        <div className={tile}>
          <span className="label-quiet">{shortBy > 0 ? "Tekort" : "Over"}</span>
          <span className={`${number} ${shortBy > 0 ? "text-bad" : "text-ok"}`}>{shortBy > 0 ? shortBy : plan.spare}</span>
        </div>
      </div>

      {/* Both add cars. Above the lists, which can be long, so they stay within reach. */}
      <div className="grid gap-2.5 sm:grid-cols-2">
        <RegisterCarFor trip={trip} drivers={rides.filter((r) => r.vehicle_type === "Car" && trip.eventIds.includes(r.linked_event_id ?? "")).map((r) => r.driver)} />
        <button type="button" onClick={() => setCarCall(true)} className="btn-primary min-w-0 flex-1 gap-2 px-3">
          <Car size={16} className="shrink-0" /> <span className="truncate">Vraag in Discord</span>
        </button>
        <CarCallSheet open={carCall} onClose={() => setCarCall(false)} tripId={trip.id} />
      </div>

      {/* What needs doing first: who has no seat yet, then the cars. The map is to look at, so it comes last. */}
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
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                  <span className="max-w-full truncate text-sm text-ink">{p.name}</span>
                  {findUser(users, p.name)?.discord_username && <span className="tag">Discord</span>}
                </div>
                <select
                  aria-label={`${p.name} in een auto zetten`}
                  className="input-field !w-32 shrink-0 !px-3 !py-2 text-sm"
                  value=""
                  disabled={carsWithRoom.length === 0}
                  onChange={(e) => e.target.value && putIn(e.target.value, p.name)}
                >
                  <option value="">{carsWithRoom.length === 0 ? "Geen plek" : "In auto…"}</option>
                  {carsWithRoom.map((r) => (
                    <option key={r.id} value={r.id}>{r.driver} ({r.total_seats - r.passengers.length} vrij)</option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card-surface overflow-hidden">
        <p className="section-label flex items-center gap-1.5 border-b-1.5 border-line px-4 py-3"><Car size={14} /> Rijden {direction === "Inbound" ? "heen" : "terug"} ({plan.cars.length})</p>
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
                    <p className="text-xs text-ink-2">
                      {countOf(r.passengers.length, "persoon", "personen")} van {r.total_seats} plekken · {isTimeOpen(r) ? "Tijd volgt" : formatTime(r.departure_time)}
                      {r.start_location ? ` · ${r.start_location}` : ""}{away !== null ? ` · ${away} km van het evenement` : ""}
                    </p>
                  </div>
                  <div className="flex w-full gap-2 sm:w-auto">
                    <button type="button" className="btn-soft flex-1" onClick={() => (pin ? deletePin.mutate(r.id) : place(r.id))}>
                      <MapPin size={14} /> {pin ? "Van de kaart" : "Zet op kaart"}
                    </button>
                    <button type="button" className="btn-danger-soft px-3.5" aria-label={`Auto van ${r.driver} weghalen`} onClick={() => setRemoving(r.id)}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                  {removing === r.id && (
                    <div className="w-full">
                      <ConfirmInline question={removeQuestion(r.driver)} confirmLabel="Weghalen" isPending={remove.isPending} onConfirm={() => removeCar(r.driver)} onCancel={() => setRemoving(null)} />
                    </div>
                  )}
                  {r.passengers.some((n) => n !== r.driver) && (
                    <div className="flex w-full flex-wrap gap-1.5">
                      {r.passengers.filter((n) => n !== r.driver).map((n) => (
                        <button key={n} type="button" onClick={() => takeOut(r, n)} aria-label={`${n} uit de auto halen`} className="chip chip-off gap-1">
                          {n} <X size={12} />
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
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
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{person.name}</span>
                <span className="text-right text-xs text-ink-2">{note}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div ref={mapBox} className="space-y-2">
      <PlanningMap
        ref={map}
        venue={venue}
        cars={mapCars}
        onMove={(rideId, lat, lng) => setPin.mutate({ rideId, lat, lng }, { onError: () => toast("error", "Kon de plek niet opslaan. Probeer opnieuw.") })}
      />
      <p className="text-xs text-ink-3">Zet een auto op de kaart en sleep hem naar waar hij vertrekt. De kaart wordt alleen hier getoond.{touchMap && " Verschuif de kaart met twee vingers."}</p>
      </div>
    </AdminPage>
  );
}
