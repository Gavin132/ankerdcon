import { useState } from "react";
import { AlertCircle, CalendarPlus, Car, CheckCircle2, Users } from "lucide-react";
import { Button } from "../common/Button";
import { EmptyState } from "../common/EmptyState";
import { NamePicker } from "../common/NamePicker";
import { SeatPicker } from "../common/SeatPicker";
import { UserAvatar } from "../common/UserAvatar";
import { SheetSection } from "../trip/SheetSection";
import { TripSheet } from "../trip/TripSheet";
import { useAddRestaurantDriver, useClaimSeat, useLeaveRestaurantDriver, useLeaveSeat, useUnassignFromDriver } from "../../hooks/useRides";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useRestaurantCars } from "../../hooks/useRestaurantCars";
import { useUsualSeats } from "../../hooks/useUsualSeats";
import { useCurrentUser } from "../../hooks/useUsers";
import { askConfirm } from "../../store/confirm.store";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { listNames } from "../../utils/format";
import { exportRideToIcs } from "../../utils/ics";
import { groupPeople } from "../../utils/people";
import { carOfPerson, restaurantCarGaps } from "../../utils/restaurantCars";
import { getRideStatus } from "../../utils/rides";
import type { Meal, RestaurantDriver, Ride, User } from "../../types";

interface Props {
  ride: Ride;
  userNames: string[];
  users: User[];
  linkedMeal?: Meal;
}

/** Who else is in this car: the driver takes one of the seats, but is not a passenger of their own. */
const riders = (d: RestaurantDriver) => d.passengers.filter((n) => n !== d.name);
const seatsLeft = (d: RestaurantDriver) => Math.max(0, d.seats - d.passengers.length);

/**
 * "Hoe ga je?" on an activity (and on a restaurant ride of its own): first your own place in one line with the one thing
 * you can do about it, then the cars as rows. Everything you do for somebody else is in one sheet ("Iemand indelen"):
 * choose who, then where they sit.
 */
export function RestaurantDetailActions({ ride, userNames, users, linkedMeal }: Props) {
  const cars = useRestaurantCars(ride, linkedMeal);
  const addDriver = useAddRestaurantDriver();
  const leaveDriver = useLeaveRestaurantDriver();
  const claim = useClaimSeat();
  const leaveSeat = useLeaveSeat();
  const unassign = useUnassignFromDriver();
  const viewer = useIsViewer();
  const { data: me } = useCurrentUser();
  const usualSeats = useUsualSeats();

  const { status } = getRideStatus(ride.departure_time);
  const canAct = status !== "past" && status !== "recent" && !viewer;
  const drivers = ride.restaurant_drivers ?? [];
  const { attendees } = cars;
  // People, not names: the same worked out for the Hub and the Vervoer sheet (`restaurantCarGaps`).
  const { unassigned, hasPassengers } = restaurantCarGaps(attendees, drivers, users);
  const busy = addDriver.isPending || leaveDriver.isPending || claim.isPending || leaveSeat.isPending || unassign.isPending || cars.isPending;

  // ── Your own car ────────────────────────────────────────────────
  const [driveOpen, setDriveOpen] = useState(false);
  const [seats, setSeats] = useState(usualSeats);
  const myCar = drivers.find((d) => d.name === cars.drivingName);
  const hasSeat = !!myCar || !!cars.seatedIn;
  const canJoin = canAct && cars.canActSelf && !hasSeat;

  function openDrive() {
    setSeats(usualSeats);
    setDriveOpen(true);
  }

  async function putDriver(name: string, count: number) {
    await cars.ensureOnMeal(name);
    await addDriver.mutateAsync({ id: ride.id, payload: { user_name: name, seats: count } });
    if (!attendees.includes(name)) await claim.mutateAsync({ id: ride.id, payload: { user_name: name } });
  }

  async function driveSelf() {
    if (!me) return;
    try {
      await putDriver(me.name, seats);
      toast("success", `Je rijdt, met ${seats} plekken.`);
      setDriveOpen(false);
    } catch (e) {
      toast("error", errorText(e, "Kon je auto niet aanmelden. Probeer opnieuw."));
    }
  }

  async function stopDriving() {
    if (!myCar) return;
    const lost = riders(myCar);
    if (lost.length > 0) {
      const sure = await askConfirm({
        title: "Rijd je niet meer?",
        message: `${listNames(lost)} ${lost.length === 1 ? "moet" : "moeten"} dan een andere auto zoeken.`,
        confirmLabel: "Auto weghalen",
        cancelLabel: "Annuleren",
        destructive: true,
      });
      if (!sure) return;
    }
    try {
      await leaveDriver.mutateAsync({ id: ride.id, payload: { user_name: myCar.name } });
      toast("success", "Je auto is weggehaald.");
    } catch (e) {
      toast("error", errorText(e, "Kon je auto niet weghalen. Probeer opnieuw."));
    }
  }

  // ── Somebody else ───────────────────────────────────────────────
  const [otherOpen, setOtherOpen] = useState(false);
  // Pressed too early: only then does the sheet say what is missing.
  const [tried, setTried] = useState(false);
  const [who, setWho] = useState("");
  /** The driver whose car they go in, "drive" for a car of their own, "none" for no car. */
  const [place, setPlace] = useState<{ to: "car"; driver: string } | { to: "drive" } | { to: "none" } | null>(null);
  const [otherSeats, setOtherSeats] = useState(usualSeats);
  const everyone = groupPeople([...userNames, ...attendees, ...drivers.flatMap((d) => [d.name, ...d.passengers])], users).map((p) => p.name);
  const whoNow = carOfPerson(who, drivers, users);
  const nowDrives = whoNow?.drives ? whoNow.car : undefined;
  const losing = nowDrives ? riders(nowDrives) : [];
  const canLeave = !!whoNow || (!linkedMeal && groupPeople(attendees, users).some((p) => p.name === who));

  function openOther(name = "") {
    setTried(false);
    setWho(name);
    setPlace(null);
    setOtherSeats(usualSeats);
    setOtherOpen(true);
  }

  async function saveOther() {
    if (!who || !place) { setTried(true); return; }
    // A list may still have them under an older name: act on that one, or they would be on it twice.
    const stored = groupPeople(attendees, users).find((p) => p.name === who)?.names ?? [who];
    try {
      if (whoNow?.drives) await leaveDriver.mutateAsync({ id: ride.id, payload: { user_name: whoNow.car.name } });
      if (place.to === "car") {
        if (!(await cars.join(place.driver, [stored[0]]))) return;
      } else if (place.to === "drive") {
        await putDriver(stored[0], otherSeats);
        toast("success", `${who} rijdt, met ${otherSeats} plekken.`);
      } else {
        if (whoNow && !whoNow.drives) await unassign.mutateAsync({ id: ride.id, payload: { user_names: whoNow.names } });
        if (!linkedMeal) await leaveSeat.mutateAsync({ id: ride.id, payload: { user_names: stored } });
        toast("success", whoNow?.drives ? `De auto van ${who} is weggehaald.` : `${who} zit niet meer in de auto.`);
      }
      setOtherOpen(false);
    } catch (e) {
      toast("error", errorText(e, "Kon dit niet opslaan. Probeer opnieuw."));
    }
  }

  const option = (on: boolean) =>
    `flex min-h-12 w-full items-center gap-3 rounded-xl border-1.5 px-4 py-2.5 text-left ${on ? "border-outline bg-brand-soft" : "border-line"}`;

  // Your own car first.
  const listed = [...drivers].sort((a, b) => Number(b.name === cars.drivingName || b.name === cars.seatedIn) - Number(a.name === cars.drivingName || a.name === cars.seatedIn));

  return (
    <>
      <section className="card-surface overflow-hidden" aria-labelledby="cars-title">
        <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-2">
          <h2 id="cars-title" className="section-label">{canAct ? "Hoe ga je?" : "Auto's"}</h2>
          {canAct && drivers.length > 0 && (
            <button type="button" onClick={() => openOther()} className="btn-ghost btn-compact -mr-2 px-2.5">
              <Users size={14} /> Iemand indelen
            </button>
          )}
        </div>

        {/* Your own place, and the one thing to do about it. */}
        {canAct && drivers.length > 0 && (
          <div className="flex items-center gap-3 border-t border-line px-4 py-3">
            <span className={`h-9 w-9 ${hasSeat ? "flex shrink-0 items-center justify-center rounded-lg pill-ok" : "icon-tile-warn"}`}>
              {hasSeat ? <CheckCircle2 size={18} /> : <Car size={18} />}
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[14px] font-semibold text-ink">
                {myCar ? "Je rijdt zelf" : cars.seatedIn ? `Je rijdt mee met ${cars.seatedIn}` : "Je hebt nog geen auto"}
              </span>
              <span className="mt-0.5 block text-[12.5px] text-ink-3">
                {myCar
                  ? seatsLeft(myCar) > 0 ? `Nog ${seatsLeft(myCar)} ${seatsLeft(myCar) === 1 ? "plek" : "plekken"} vrij` : "Je auto is vol"
                  : cars.seatedIn ? "Je plek is geregeld"
                  : drivers.some((d) => seatsLeft(d) > 0) ? "Stap hieronder in, of rijd zelf" : "Alle auto's zijn vol"}
              </span>
            </span>
            {myCar ? (
              <button type="button" disabled={busy} onClick={stopDriving} className="btn-soft btn-compact shrink-0 px-3">Auto weghalen</button>
            ) : cars.seatedIn ? (
              <button type="button" disabled={busy} onClick={() => cars.leaveSelf(cars.seatedIn!)} className="btn-soft btn-compact shrink-0 px-3">Uitstappen</button>
            ) : (
              <button type="button" onClick={openDrive} className="btn-soft btn-compact shrink-0 px-3">Ik kan rijden</button>
            )}
          </div>
        )}

        {drivers.length === 0 ? (
          <div className="border-t border-line p-4">
            <EmptyState
              compact
              icon={<Car size={22} />}
              title="Nog geen auto's"
              description={`Wie rijdt er naar ${ride.start_location}?`}
              action={canAct && <Button onClick={openDrive}><Car size={16} /> Ik kan rijden</Button>}
            />
          </div>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {listed.map((d) => {
              const left = seatsLeft(d);
              const with_ = riders(d);
              return (
                <li key={d.name} className="flex items-center gap-3 px-4 py-3">
                  <UserAvatar name={d.name} className="h-9 w-9 shrink-0 text-[12px]" />
                  <span className="min-w-0 flex-1 leading-tight">
                    <span className="block truncate text-[14px] font-semibold text-ink">{d.name}</span>
                    <span className="mt-0.5 block text-[12.5px] text-ink-2">{with_.length > 0 ? `Met ${listNames(with_)}` : "Nog geen meerijders"}</span>
                  </span>
                  <span className={`shrink-0 text-[12.5px] tabular-nums ${left === 0 ? "font-semibold text-bad" : "text-ink-2"}`}>{left === 0 ? "Vol" : `${left} vrij`}</span>
                  {canJoin && left > 0 && (
                    <button type="button" disabled={busy} onClick={() => cars.joinSelf(d.name)} aria-label={`Instappen bij ${d.name}`} className="btn-primary btn-compact shrink-0 px-3">
                      Instappen
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {/* Who has no car yet, or that everyone does. */}
        {unassigned.length > 0 && drivers.length > 0 && (
          <div className="border-t border-line px-4 py-3">
            <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
              <AlertCircle size={16} className="shrink-0 text-warn" />
              Nog geen auto
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {unassigned.map((person) =>
                canAct ? (
                  <button key={person.name} type="button" onClick={() => openOther(person.name)} aria-label={`${person.name} indelen`} className="chip chip-off gap-1.5">
                    <UserAvatar name={person.name} user={person.user} className="h-5 w-5 text-[8px]" /> {person.name}
                  </button>
                ) : (
                  <span key={person.name} className="tag">{person.name}</span>
                ),
              )}
            </div>
          </div>
        )}
        {drivers.length > 0 && hasPassengers && unassigned.length === 0 && (
          <p className="flex items-center gap-2 border-t border-line px-4 py-3 text-[13px] font-semibold text-ok">
            <CheckCircle2 size={16} className="shrink-0" /> Iedereen heeft een auto.
          </p>
        )}

        <button type="button" onClick={() => exportRideToIcs(ride)} className="flex min-h-11 w-full items-center gap-2 border-t border-line px-4 text-[13px] font-semibold text-brand-text hover:bg-sunken">
          <CalendarPlus size={16} /> Zet de rit in je agenda
        </button>
      </section>

      <TripSheet
        open={driveOpen}
        onClose={() => setDriveOpen(false)}
        title="Ik kan rijden"
        subtitle={linkedMeal?.meal_name}
        footer={<Button onClick={driveSelf} loading={busy} className="w-full">Auto aanbieden</Button>}
      >
        <SheetSection><SeatPicker value={seats} onChange={setSeats} /></SheetSection>
      </TripSheet>

      <TripSheet
        open={otherOpen}
        onClose={() => setOtherOpen(false)}
        title="Iemand indelen"
        subtitle={linkedMeal?.meal_name}
        footer={
          <Button onClick={saveOther} loading={busy} className="w-full">
            {!who || !place ? "Opslaan" : place.to === "car" ? `${who} rijdt mee met ${place.driver}` : place.to === "drive" ? `${who} rijdt zelf` : nowDrives ? `Auto van ${who} weghalen` : `${who} uit de auto`}
          </Button>
        }
      >
        <SheetSection>
          <NamePicker options={everyone} value={who} onChange={(n) => { setWho(n); setPlace(null); setTried(false); }} color="sky" invalid={tried && !who} />
          {tried && !who && <p className="field-error" role="alert">Kies eerst een naam.</p>}
        </SheetSection>
        {who && (
          <SheetSection>
            <p className="field-label">Waar zit {who}?</p>
            <div className="space-y-2">
              {drivers.filter((d) => d !== nowDrives).map((d) => {
                const here = whoNow?.car === d;
                const full = seatsLeft(d) === 0 && !here;
                const on = here ? !place : place?.to === "car" && place.driver === d.name;
                return (
                  <button key={d.name} type="button" disabled={full} aria-pressed={on} onClick={() => setPlace(here ? null : { to: "car", driver: d.name })} className={`${option(on)} disabled:opacity-50`}>
                    <Car size={16} className="shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">Bij {d.name}</span>
                    <span className="shrink-0 text-[12.5px] text-ink-2">{here ? "Zit hier nu" : full ? "Vol" : `${seatsLeft(d)} vrij`}</span>
                  </button>
                );
              })}
              <button type="button" aria-pressed={nowDrives ? !place : place?.to === "drive"} onClick={() => setPlace(nowDrives ? null : { to: "drive" })} className={option(nowDrives ? !place : place?.to === "drive")}>
                <Car size={16} className="shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 text-[14px] font-semibold text-ink">Rijdt zelf</span>
                {nowDrives && <span className="shrink-0 text-[12.5px] text-ink-2">Nu</span>}
              </button>
              {canLeave && (
                <button type="button" aria-pressed={place?.to === "none"} onClick={() => setPlace({ to: "none" })} className={option(place?.to === "none")}>
                  <span className="min-w-0 flex-1 text-[14px] font-semibold text-ink">{linkedMeal ? "Geen auto" : "Gaat niet mee"}</span>
                </button>
              )}
            </div>
            {tried && !place && <p className="field-error" role="alert">Kies een andere plek voor {who}.</p>}
            {place?.to === "drive" && <div className="mt-4"><SeatPicker label="Totaal aantal plekken in de auto" forOther value={otherSeats} onChange={setOtherSeats} /></div>}
            {place && losing.length > 0 && <p className="mt-3 text-[13px] text-ink-2">{listNames(losing)} {losing.length === 1 ? "moet" : "moeten"} dan een andere auto zoeken.</p>}
            {place?.to === "none" && linkedMeal && <p className="mt-3 text-[13px] text-ink-2">Aangemeld voor de activiteit blijft {who} gewoon.</p>}
          </SheetSection>
        )}
      </TripSheet>
    </>
  );
}
