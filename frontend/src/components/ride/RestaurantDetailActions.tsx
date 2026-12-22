import { useState } from "react";
import { AnimatePresence } from "framer-motion";
import {
  Car,
  UserMinus,
  AlertCircle,
  CheckCircle2,
  CalendarPlus,
  ArrowRight,
} from "lucide-react";
import { Button } from "../common/Button";
import { TripSheet } from "../trip/TripSheet";
import { NamePicker } from "../common/NamePicker";
import { SeatPicker } from "../common/SeatPicker";
import { AvatarStack } from "../common/AvatarStack";
import { CarCard } from "./CarCard";
import {
  useClaimSeat,
  useLeaveSeat,
  useAddRestaurantDriver,
  useLeaveRestaurantDriver,
  useAssignToDriver,
  useUnassignFromDriver,
} from "../../hooks/useRides";
import { useRestaurantCars } from "../../hooks/useRestaurantCars";
import { useCurrentUser, useMyNames } from "../../hooks/useUsers";
import { useIsViewer } from "../../hooks/useIsViewer";
import { ownEntries } from "../../utils/signup";
import { exportRideToIcs } from "../../utils/ics";
import { getRideStatus } from "../../utils/rides";
import { restaurantCarGaps } from "../../utils/restaurantCars";
import { toast } from "../../store/toast.store";
import type { Meal, Ride, User } from "../../types";
import { EmptyState } from "../common/EmptyState";
import { useUsualSeats } from "../../hooks/useUsualSeats";

interface Props {
  ride: Ride;
  userNames: string[];
  users: User[];
  linkedMeal?: Meal;
}

export function RestaurantDetailActions({
  ride,
  userNames,
  users,
  linkedMeal,
}: Props) {
  const [driverOpen, setDriverOpen] = useState(false);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [assignPersonOpen, setAssignPersonOpen] = useState(false);
  const [driverName, setDriverName] = useState("");
  const usualSeats = useUsualSeats();
  const [driverSeats, setDriverSeats] = useState(usualSeats);
  const [leaveName, setLeaveName] = useState("");
  const [assignPersonName, setAssignPersonName] = useState("");
  const [assignPersonDriver, setAssignPersonDriver] = useState("");

  const addDriverMutation = useAddRestaurantDriver();
  const leaveDriverMutation = useLeaveRestaurantDriver();
  const claimMutation = useClaimSeat();
  const leaveSeatMutation = useLeaveSeat();
  const assignMutation = useAssignToDriver();
  const unassignMutation = useUnassignFromDriver();
  const cars = useRestaurantCars(ride, linkedMeal);

  const viewer = useIsViewer();
  const { myNames } = useMyNames();
  const { data: me } = useCurrentUser();
  const { status } = getRideStatus(ride.departure_time);
  const canAct = status !== "past" && status !== "recent" && !viewer;

  const drivers = ride.restaurant_drivers ?? [];
  const attendees = linkedMeal ? (linkedMeal.participants ?? []) : ride.passengers;
  const driverNames = new Set(drivers.map((d) => d.name));
  // People, not names: the same worked out for the Hub and the Vervoer sheet (`restaurantCarGaps`).
  const { unassigned, hasPassengers } = restaurantCarGaps(attendees, drivers, users);
  // Who can be taken out: with an activity that is whoever sits in a car (leaving the activity is a button of its own, on
  // top of the page); a ride without one has no other list, so everybody on it.
  const inCars = Array.from(
    new Set([...(linkedMeal ? [] : attendees), ...drivers.flatMap((d) => [d.name, ...d.passengers])]),
  );
  const leaverDrives = driverNames.has(leaveName.trim());

  /** "Ik rijd" starts with you filled in; pick someone else if you are registering their car. */
  function openDriver() {
    setDriverName(me && !cars.drivingName ? me.name : "");
    setDriverSeats(usualSeats);
    setDriverOpen(true);
  }

  async function handleAddDriver() {
    if (!driverName.trim()) return;
    try {
      await cars.ensureOnMeal(driverName.trim());
      await addDriverMutation.mutateAsync({
        id: ride.id,
        payload: { user_name: driverName.trim(), seats: driverSeats },
      });
      if (!attendees.includes(driverName.trim())) {
        await claimMutation.mutateAsync({
          id: ride.id,
          payload: { user_name: driverName.trim() },
        });
      }
      toast(
        "success",
        `${driverName.trim()} rijdt mee (${driverSeats} plaatsen)`,
      );
      setDriverName("");
      setDriverOpen(false);
    } catch {
      toast("error", "Kon chauffeur niet registreren.");
    }
  }

  async function handleAssignPerson() {
    if (!assignPersonName || !assignPersonDriver) return;
    try {
      await cars.ensureOnMeal(assignPersonName);
      if (!attendees.includes(assignPersonName)) {
        await claimMutation.mutateAsync({ id: ride.id, payload: { user_name: assignPersonName } });
      }
      await assignMutation.mutateAsync({
        id: ride.id,
        payload: { user_name: assignPersonName, driver_name: assignPersonDriver },
      });
      toast("success", `${assignPersonName} rijdt mee met ${assignPersonDriver}`);
      setAssignPersonOpen(false);
      setAssignPersonName("");
      setAssignPersonDriver("");
    } catch {
      toast("error", "Kon niet toewijzen.");
    }
  }

  async function handleLeave() {
    if (!leaveName.trim()) return;
    const isDriver = driverNames.has(leaveName.trim());
    try {
      if (isDriver) {
        await leaveDriverMutation.mutateAsync({
          id: ride.id,
          payload: { user_name: leaveName.trim() },
        });
      } else {
        await unassignMutation.mutateAsync({
          id: ride.id,
          payload: { user_name: leaveName.trim() },
        });
      }
      await leaveSeatMutation.mutateAsync({
        id: ride.id,
        payload: { user_name: leaveName.trim() },
      });
      toast("success", isDriver ? `De auto van ${leaveName.trim()} is weggehaald.` : `${leaveName.trim()} zit niet meer in de auto.`);
      setLeaveName("");
      setLeaveOpen(false);
    } catch {
      toast("error", "Kon niet uit de auto halen. Probeer opnieuw.");
    }
  }

  const allClear =
    drivers.length > 0 &&
    hasPassengers &&
    unassigned.length === 0;

  return (
    <>
      <div className="space-y-4">
        {/* Everyone has a car: the one good-news line. (Who still has none is the box under the cars.) */}
        {allClear && canAct && (
          <div className="notice-ok flex items-center gap-2 px-4 py-3 text-sm font-semibold text-ok">
            <CheckCircle2 size={16} className="shrink-0" />
            Iedereen heeft een auto.
          </div>
        )}

        {/* Cars section */}
        <div className="card-surface overflow-hidden">
          <div className="space-y-4 px-4 py-4">
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="whitespace-nowrap">
                <h2 className="section-label">
                  Auto's
                </h2>
                <p className="mt-0.5 whitespace-nowrap font-display text-[26px] font-extrabold leading-none text-ink">
                  {drivers.length}{" "}
                  <span className="font-sans text-sm font-semibold text-ink-3">
                    {drivers.length === 1 ? "auto" : "auto's"} beschikbaar
                  </span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 ml-auto">
                {canAct && inCars.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setLeaveName(ownEntries(inCars, myNames)[0] ?? "");
                      setLeaveOpen(true);
                    }}
                    className="btn-soft btn-compact px-3.5"
                  >
                    <UserMinus size={14} /> Uit de auto
                  </button>
                )}
                {canAct && !cars.drivingName && drivers.length > 0 && (
                  <button type="button" onClick={openDriver} className="btn-soft btn-compact px-3.5">
                    <Car size={14} /> Ik kan rijden
                  </button>
                )}
              </div>
            </div>

            {/* Car cards */}
            {drivers.length === 0 ? (
              <EmptyState
                compact
                icon={<Car size={22} />}
                title="Nog geen auto's aangemeld"
                description={`Wie rijdt er mee naar ${ride.start_location}?`}
                action={
                  canAct && (
                    <Button onClick={openDriver}>
                      <Car size={16} />
                      Eerste auto aanmelden
                    </Button>
                  )
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <AnimatePresence mode="popLayout">
                  {drivers.map((d) => (
                    <CarCard
                      key={d.name}
                      driver={d}
                      canAct={canAct}
                      userNames={userNames}
                      cars={cars}
                    />
                  ))}
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>

        {/* Who has no car yet */}
        {unassigned.length > 0 && (
          <div className="notice-warn space-y-3 px-4 py-3.5">
            <div className="flex items-center gap-2">
              <AlertCircle size={16} className="shrink-0 text-warn" />
              <p className="text-sm font-semibold leading-tight text-ink">
                {unassigned.length}{" "}
                {unassigned.length === 1 ? "persoon heeft" : "personen hebben"}{" "}
                nog geen auto
              </p>
            </div>
            <div className="space-y-2">
              {unassigned.map((person) => (
                <div key={person.name} className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <AvatarStack names={[person.name]} size="sm" ringClass="!border-0" />
                    <span className="truncate text-sm font-semibold text-ink">{person.name}</span>
                  </div>
                  {canAct && drivers.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAssignPersonName(person.names[0]);
                        setAssignPersonDriver("");
                        setAssignPersonOpen(true);
                      }}
                      className="btn-soft shrink-0 px-3"
                    >
                      Toewijzen
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Calendar export */}
        <button
          onClick={() => exportRideToIcs(ride)}
          className="btn-soft w-full px-4"
        >
          <CalendarPlus size={14} />
          Zet in je agenda
        </button>
      </div>

      {/* Ik rijd */}
      <TripSheet
        open={driverOpen}
        onClose={() => {
          setDriverOpen(false);
          setDriverName("");
        }}
        title="Ik kan rijden"
        subtitle="Hoeveel mensen kun je meenemen?"
        footer={
          <Button
            onClick={handleAddDriver}
            loading={addDriverMutation.isPending || claimMutation.isPending}
            className="w-full"
            disabled={!driverName.trim()}
          >
            <Car size={16} />
            {driverName.trim() ? `${driverName} rijdt met ${driverSeats} plaatsen` : "Selecteer een naam"}
          </Button>
        }
      >
        <div className="space-y-4">
          <NamePicker options={userNames} value={driverName} onChange={setDriverName} color="sky" />
          <SeatPicker value={driverSeats} onChange={setDriverSeats} />
        </div>
      </TripSheet>

      {/* Uit de auto */}
      <TripSheet
        open={leaveOpen}
        onClose={() => {
          setLeaveOpen(false);
          setLeaveName("");
        }}
        title="Uit de auto"
        subtitle="Wie rijdt er niet meer mee?"
        footer={
          <Button
            onClick={handleLeave}
            variant="danger"
            loading={leaveDriverMutation.isPending || leaveSeatMutation.isPending || unassignMutation.isPending}
            className="w-full"
            disabled={!leaveName.trim()}
          >
            {!leaveName ? "Selecteer een naam" : leaverDrives ? `Auto van ${leaveName} weghalen` : `${leaveName} uit de auto`}
          </Button>
        }
      >
        <NamePicker options={inCars} value={leaveName} onChange={setLeaveName} color="rose" />
        {linkedMeal && <p className="mt-3 text-[13px] text-ink-2">Aangemeld voor de activiteit blijf je gewoon.</p>}
        {leaverDrives && <p className="mt-3 text-[13px] text-ink-2">Wie met {leaveName} meereed, moet een andere auto zoeken.</p>}
      </TripSheet>

      {/* Wijs toe */}
      <TripSheet
        open={assignPersonOpen}
        onClose={() => { setAssignPersonOpen(false); setAssignPersonName(""); setAssignPersonDriver(""); }}
        title={`${assignPersonName} toewijzen`}
        subtitle="Kies een auto om deze persoon in te plaatsen"
        footer={
          <Button
            onClick={handleAssignPerson}
            loading={assignMutation.isPending || claimMutation.isPending}
            className="w-full"
            disabled={!assignPersonDriver}
          >
            <ArrowRight size={16} />
            {assignPersonDriver ? `${assignPersonName} → ${assignPersonDriver}` : "Selecteer een auto"}
          </Button>
        }
      >
        <div className="space-y-3">
          {drivers.map((d) => {
            const isFull = d.passengers.length >= d.seats;
            const isSelected = assignPersonDriver === d.name;
            return (
              <button
                key={d.name}
                type="button"
                disabled={isFull}
                onClick={() => setAssignPersonDriver(d.name)}
                aria-pressed={isSelected}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left transition-colors ${
                  isSelected
                    ? "border-1.5 border-outline bg-brand-soft"
                    : isFull
                    ? "cursor-not-allowed border-1.5 border-line opacity-50"
                    : "cursor-pointer border-1.5 border-line hover:border-ink-3"
                }`}
              >
                <div className="flex items-center gap-2">
                  <Car size={14} className={isSelected ? "text-ink" : "text-ink-3"} />
                  <span className="font-semibold text-ink">{d.name}</span>
                </div>
                <span className={`font-mono text-xs font-semibold tabular-nums ${isFull ? "text-bad" : "text-ok"}`}>
                  {d.passengers.length}/{d.seats} {isFull ? "vol" : "vrij"}
                </span>
              </button>
            );
          })}
        </div>
      </TripSheet>
    </>
  );
}
