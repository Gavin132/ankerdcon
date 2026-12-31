import { errorText } from "../../utils/errorText";
import { useRef, useState } from "react";
import type L from "leaflet";
import { UserAvatar } from "../../components/common/UserAvatar";
import { RemoveCarSheet } from "../../components/ride/RemoveCarSheet";
import { SheetDanger } from "../../components/trip/SheetDanger";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { TripSheet } from "../../components/trip/TripSheet";
import { useAdminUsers, useDeletePlanPin, usePlanPins, useSetPlanPin } from "../../hooks/useAdmin";
import { useClaimSeat, useDeleteRide, useLeaveSeat, useRides, useTransportAnswers } from "../../hooks/useRides";
import { onOverlayEntry } from "../../utils/backStack";
import { useIsDesktop } from "../../hooks/useIsWideScreen";
import { useStoredState } from "../../hooks/useStoredState";
import { toast, toastUndo } from "../../store/toast.store";
import type { Ride } from "../../types";
import { countOf, dayLabel, formatTime } from "../../utils/format";
import { touchMap } from "../../utils/mapGestures";
import { findUser, groupPeople } from "../../utils/people";
import { distanceKm, planDay, stayNote, type PlanDirection } from "../../utils/planning";
import { needsRehoming } from "../../utils/rehome";
import { isTimeOpen } from "../../utils/rides";
import { tripPeople, tripRides, type Trip } from "../../utils/trips";
import { useMeals } from "../../hooks/useMeals";
import { RideDrawer } from "./AdminRidesPage";
import { AdminPick, AdminRows } from "./components/AdminRows";
import { CarCallSheet } from "./components/CarCallSheet";
import { ParticipantList } from "./components/ParticipantList";
import { PlanningMap, type PlanCar } from "./components/PlanningMap";
import { RegisterCarFor } from "./components/RegisterCarFor";

export type TransportView = "planning" | "map" | "visitors" | "rides" | "parking";

interface PlanView {
  tripId: string | null;
  dayIndex: number;
  direction: PlanDirection;
}
const isPlanView = (v: unknown): v is PlanView => {
  const o = v as PlanView | null;
  return !!o && typeof o === "object" && (o.tripId === null || typeof o.tripId === "string") && Number.isInteger(o.dayIndex) && (o.direction === "Inbound" || o.direction === "Outbound");
};

/**
 * Beheer > an event > Vervoer: for one way on one day, who has no seat yet and which cars there are. A tap on a person or a car
 * does the rest. The map, everybody's own days, all rides and the parking spots are one row each, and open instead of this.
 */
export function AdminPlanningPage({ trip, view, onView, parkedCars }: { trip: Trip; view: "planning" | "map" | "visitors"; onView: (view: TransportView, replace?: boolean) => void; parkedCars: number }) {
  // The ride list the rest of the app uses, so putting somebody in a car shows at once and stays in step.
  const { data: rides = [] } = useRides();
  const { data: meals = [] } = useMeals();
  const claim = useClaimSeat();
  const leave = useLeaveSeat();
  const remove = useDeleteRide();
  const { data: users = [] } = useAdminUsers();
  const { data: pins = [] } = usePlanPins();
  const setPin = useSetPlanPin();
  const deletePin = useDeletePlanPin();
  const { data: answers = [] } = useTransportAnswers(trip.id);
  const map = useRef<L.Map>(null);
  const desktop = useIsDesktop();

  // Whose seat or which car the sheet is about; kept while it slides away.
  const [seatFor, setSeatFor] = useState("");
  const [seatOpen, setSeatOpen] = useState(false);
  const [carId, setCarId] = useState("");
  const [carOpen, setCarOpen] = useState(false);
  const [editing, setEditing] = useState<Ride | null>(null);
  // A car with people in it: they get another car first.
  const [leavingCar, setLeavingCar] = useState<Ride[]>([]);
  const [leavingOpen, setLeavingOpen] = useState(false);
  const [carCall, setCarCall] = useState(false);

  // The day and direction survive a reload of the tab, for the trip they were chosen for.
  const [stored, setStored] = useStoredState<PlanView>("ankerd:planning", { tripId: trip.id, dayIndex: 0, direction: "Inbound" }, isPlanView);
  const last = trip.days.length - 1;
  // Every way on every day that somebody travels or drives; the way there on the first day and back on the last always.
  const legs = trip.days.flatMap((d, dayIndex) => (["Inbound", "Outbound"] as const).map((direction) => {
    const plan = planDay(trip, rides, users, dayIndex, direction, answers);
    return { key: `${direction}-${dayIndex}`, dayIndex, direction, plan, name: `${direction === "Inbound" ? "Heen" : "Terug"}, ${dayLabel(d.date)}` };
  })).filter((l) => l.plan.travellers.length > 0 || l.plan.cars.length > 0 || (l.direction === "Inbound" ? l.dayIndex === 0 : l.dayIndex === last));
  const leg = (stored.tripId === trip.id && legs.find((l) => l.dayIndex === stored.dayIndex && l.direction === stored.direction)) || legs[0];
  const { plan, direction } = leg;

  const pinOf = new Map(pins.map((p) => [p.ride_id, p]));
  const venue = trip.locationCoords ? { lat: trip.locationCoords.latitude, lng: trip.locationCoords.longitude, label: trip.title } : null;
  const mapCars: PlanCar[] = plan.cars.flatMap((r) => {
    const pin = pinOf.get(r.id);
    return pin ? [{ rideId: r.id, label: r.driver, seats: r.total_seats, lat: pin.lat, lng: pin.lng }] : [];
  });
  const visitors = tripPeople(trip, users).map((person) => ({ person, note: stayNote(trip, person) })).filter((x) => x.note);

  const nameOf = (s: string) => findUser(users, s)?.name ?? s;
  const free = (r: Ride) => Math.max(0, r.total_seats - r.passengers.length);
  const withRoom = plan.cars.filter((r) => free(r) > 0);
  const timeOf = (r: Ride) => (isTimeOpen(r) ? "Tijd volgt" : formatTime(r.departure_time));
  const others = (r: Ride) => groupPeople(r.passengers, users).map((p) => p.name).filter((n) => n !== nameOf(r.driver));
  const failed = (text: string) => ({ onError: (e: unknown) => toast("error", e instanceof Error && e.message ? e.message : text) });
  const putIn = (ride: Ride, name: string) =>
    claim.mutate({ id: ride.id, payload: { user_name: name } }, {
      ...failed("Kon niemand in de auto zetten. Probeer opnieuw."),
      onSuccess: () => toast("success", `${nameOf(name)} rijdt mee met ${nameOf(ride.driver)}.`),
    });
  function takeOut(ride: Ride, name: string) {
    // The list shows people by their own name; the ride may have them under another.
    const as = ride.passengers.find((p) => nameOf(p) === name) ?? name;
    leave.mutate({ id: ride.id, payload: { user_name: as } }, {
      ...failed("Kon niet uit de auto halen. Probeer opnieuw."),
      onSuccess: () => toastUndo(`${name} zit niet meer bij ${nameOf(ride.driver)} in de auto.`, () => putIn(ride, as)),
    });
  }

  const car = rides.find((r) => r.id === carId);
  const carPin = car && pinOf.get(car.id);
  const away = carPin && venue ? Math.round(distanceKm(carPin, venue)) : null;

  /** Every ride of this driver's car on the trip: somebody who does not come after all drives neither way. */
  const carOf = (driver: string) =>
    rides.filter((r) => r.vehicle_type === "Car" && r.direction !== "Restaurant" && trip.eventIds.includes(r.linked_event_id ?? "") && nameOf(r.driver) === nameOf(driver));
  const mustRehome = !!car && carOf(car.driver).some((r) => needsRehoming(r, users));

  async function removeCar(driver: string) {
    if (mustRehome) {
      setCarOpen(false);
      setLeavingCar(carOf(driver));
      setLeavingOpen(true);
      return;
    }
    try {
      for (const ride of carOf(driver)) await remove.mutateAsync(ride.id);
      toast("success", `De auto van ${driver} is weggehaald.`);
      setCarOpen(false);
    } catch (e) {
      toast("error", errorText(e, "Kon de auto niet weghalen. Probeer opnieuw."));
    }
  }

  function toggleOnMap(ride: Ride) {
    const pin = pinOf.get(ride.id);
    if (pin) {
      deletePin.mutate(ride.id, {
        ...failed("Kon de auto niet van de kaart halen. Probeer opnieuw."),
        onSuccess: () => toastUndo(`De auto van ${nameOf(ride.driver)} is van de kaart.`, () => setPin.mutate({ rideId: ride.id, lat: pin.lat, lng: pin.lng })),
      });
      return;
    }
    // Next to the event (or in the middle of the country); the admin drags it from there.
    // Each a little further along, so a second car does not land on top of the first.
    const beside = { lat: 0.04, lng: 0.03 * mapCars.length };
    const at = { lat: (venue?.lat ?? 52.1) + beside.lat, lng: (venue?.lng ?? 5.3) + beside.lng };
    setPin.mutate({ rideId: ride.id, ...at }, {
      ...failed("Kon de auto niet op de kaart zetten. Probeer opnieuw."),
      onSuccess: () => { if (view !== "map" && !desktop) onView("map", onOverlayEntry()); setCarOpen(false); },
    });
  }

  const legPick = (
    <AdminPick
      label="Heen of terug, en welke dag"
      value={leg.key}
      onChange={(key) => { const l = legs.find((x) => x.key === key); if (l) setStored({ tripId: trip.id, dayIndex: l.dayIndex, direction: l.direction }); }}
      options={legs.map((l) => ({ value: l.key, label: l.plan.withoutSeat.length > 0 ? `${l.name} (${l.plan.withoutSeat.length} zonder plek)` : l.name }))}
    >
      {leg.name}
    </AdminPick>
  );

  const mapView = (
    <>
        <PlanningMap
          ref={map}
          venue={venue}
          cars={mapCars}
          onMove={(rideId, lat, lng) => setPin.mutate({ rideId, lat, lng }, failed("Kon de plek niet opslaan. Probeer opnieuw."))}
        />
        <p className="text-[13px] text-ink-2">
          {mapCars.length === 0 ? "Zet een auto op de kaart en sleep hem naar waar die vertrekt." : "Sleep een auto naar waar die vertrekt."}{touchMap && " Verschuif de kaart met twee vingers."}
        </p>
    </>
  );
  const offMap = plan.cars.filter((r) => !pinOf.has(r.id));

  if (view === "map") {
    return (
      <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start lg:gap-5 lg:space-y-0">
        <div className="space-y-3">
        {legPick}
        {mapView}
        </div>
        {plan.cars.length === 0 ? <p className="text-[15px] text-ink-2">Er zijn nog geen auto's voor deze rit.</p> : (
          <AdminRows label={direction === "Inbound" ? "Auto's heen" : "Auto's terug"}>
            {plan.cars.map((r) => (
              <SheetRow
                key={r.id}
                lead={<UserAvatar name={r.driver} className="h-9 w-9 text-xs" />}
                title={nameOf(r.driver)}
                sub={[r.start_location || "Plek onbekend", free(r) > 0 ? `${free(r)} vrij` : "vol"].join(" · ")}
                action={
                  <button type="button" disabled={setPin.isPending || deletePin.isPending} onClick={() => toggleOnMap(r)} className={`${pinOf.has(r.id) ? "btn-soft" : "btn-primary"} !px-3`}>
                    {pinOf.has(r.id) ? "Van kaart" : "Zet op kaart"}
                  </button>
                }
              />
            ))}
          </AdminRows>
        )}
      </div>
    );
  }

  if (view === "visitors") {
    return (
      <AdminRows label="Later of eerder weg">
        {visitors.map(({ person, note }) => (
          <SheetRow key={person.name} lead={<UserAvatar name={person.name} className="h-9 w-9 text-xs" />} title={person.name} sub={note} />
        ))}
      </AdminRows>
    );
  }

  const short = plan.withoutSeat.length;
  return (
    <div className="xl:grid xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] xl:items-start xl:gap-6">
    <div className="space-y-6">
      <div className="space-y-3">
        {legPick}
        <div>
          <p className="flex items-baseline gap-2.5">
            {short > 0 && <span className="font-display text-[40px] font-extrabold leading-none tabular-nums text-ink">{short}</span>}
            <span className="text-[15px] text-ink-2">{plan.travellers.length === 0 ? "Niemand reist dan." : short === 0 ? "Iedereen heeft een plek." : "nog zonder plek"}</span>
          </p>
          <p className="mt-1 text-[13px] text-ink-2">{countOf(plan.travellers.length, "persoon", "mensen")} · {countOf(plan.cars.length, "auto", "auto's")} · {countOf(plan.seats, "plek", "plekken")}</p>
        </div>
      </div>

      {/* Both add cars. Above the lists, which can be long, so they stay within reach. */}
      <div className="grid gap-2 min-[360px]:grid-cols-2">
        <RegisterCarFor trip={trip} drivers={rides.filter((r) => r.vehicle_type === "Car" && trip.eventIds.includes(r.linked_event_id ?? "")).map((r) => r.driver)} />
        <button type="button" onClick={() => setCarCall(true)} className="btn-primary min-w-0 px-2">Vraag in Discord</button>
      </div>

      {short > 0 && (
        <AdminRows label="Nog zonder plek">
          {plan.withoutSeat.map((p) => (
            <SheetRow
              key={p.name}
              lead={<UserAvatar name={p.name} className="h-9 w-9 text-xs" />}
              title={p.name}
              right={withRoom.length > 0 ? <span className="font-semibold text-brand-text">Kies auto</span> : "Geen plek"}
              onClick={withRoom.length > 0 ? () => { setSeatFor(p.name); setSeatOpen(true); } : undefined}
            />
          ))}
        </AdminRows>
      )}

      {plan.cars.length > 0 && (
        <AdminRows label={direction === "Inbound" ? "Auto's heen" : "Auto's terug"}>
          {plan.cars.map((r) => (
            <SheetRow
              key={r.id}
              lead={<UserAvatar name={r.driver} className="h-9 w-9 text-xs" />}
              title={nameOf(r.driver)}
              sub={[timeOf(r), others(r).length > 0 ? `met ${others(r).join(", ")}` : "nog niemand mee"].join(" · ")}
              right={free(r) > 0 ? `${free(r)} vrij` : "vol"}
              onClick={() => { setCarId(r.id); setCarOpen(true); }}
            />
          ))}
        </AdminRows>
      )}

      <AdminRows>
        {!desktop && <SheetRow title="Kaart" sub="Waar de auto's vertrekken" onClick={() => onView("map")} />}
        {visitors.length > 0 && <SheetRow title="Later of eerder weg" right={visitors.length} onClick={() => onView("visitors")} />}
        <SheetRow title="Alle ritten" right={tripRides(rides, meals, trip).length} onClick={() => onView("rides")} />
        <SheetRow title="Parkeerplekken" right={parkedCars} onClick={() => onView("parking")} />
      </AdminRows>
    </div>

      {/* On a computer the map is beside the lists, so who has no seat and which car passes there are in one view. */}
      {desktop && (
        <section aria-label="Kaart" className="sticky top-20 space-y-3">
          {mapView}
          {offMap.length > 0 && (
            <AdminRows label="Nog niet op de kaart">
              {offMap.map((r) => (
                <SheetRow
                  key={r.id}
                  lead={<UserAvatar name={r.driver} className="h-9 w-9 text-xs" />}
                  title={nameOf(r.driver)}
                  sub={r.start_location || "Plek onbekend"}
                  action={<button type="button" disabled={setPin.isPending} onClick={() => toggleOnMap(r)} className="btn-soft !px-3">Zet op kaart</button>}
                />
              ))}
            </AdminRows>
          )}
        </section>
      )}

      <TripSheet open={seatOpen} onClose={() => setSeatOpen(false)} title={`Auto voor ${seatFor}`} subtitle={leg.name}>
        <SheetRows label="Auto's met plek">
          {withRoom.map((r) => (
            <SheetRow
              key={r.id}
              lead={<UserAvatar name={r.driver} className="h-9 w-9 text-xs" />}
              title={nameOf(r.driver)}
              sub={[timeOf(r), r.start_location].filter(Boolean).join(" · ")}
              right={`${free(r)} vrij`}
              onClick={() => { putIn(r, seatFor); setSeatOpen(false); }}
            />
          ))}
        </SheetRows>
      </TripSheet>

      <TripSheet
        open={carOpen && !!car}
        onClose={() => setCarOpen(false)}
        title={car ? nameOf(car.driver) : ""}
        subtitle={car && [timeOf(car), car.start_location, away !== null && `${away} km van het evenement`].filter(Boolean).join(" · ")}
      >
        {car && (
          <div className="space-y-8">
            <ParticipantList participants={others(car)} label="Rijden mee" removeLabel="Eruit halen" isPending={leave.isPending} onRemove={(n) => takeOut(car, n)} />
            <SheetRows>
              <SheetRow title="Rit wijzigen" sub="Tijd, plek en aantal plekken" onClick={() => { setCarOpen(false); setEditing(car); }} />
              <SheetRow title={carPin ? "Van de kaart" : "Zet op kaart"} onClick={() => toggleOnMap(car)} />
            </SheetRows>
            <SheetDanger
              label="Auto weghalen"
              title={`Auto van ${nameOf(car.driver)} weghalen?`}
              message="De auto verdwijnt heen en terug."
              confirmLabel="Weghalen"
              direct={mustRehome}
              disabled={remove.isPending}
              onConfirm={() => void removeCar(car.driver)}
            />
          </div>
        )}
      </TripSheet>

      <RideDrawer key={editing?.id ?? "none"} ride={editing} onClose={() => setEditing(null)} />
      <CarCallSheet open={carCall} onClose={() => setCarCall(false)} tripId={trip.id} />
      <RemoveCarSheet rides={leavingCar} open={leavingOpen} onClose={() => setLeavingOpen(false)} />
    </div>
  );
}
