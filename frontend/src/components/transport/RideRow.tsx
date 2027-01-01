import { errorText } from "../../utils/errorText";
import { useEffect, useState } from "react";
import { useClockTick } from "../../hooks/useClockTick";
import { Link } from "react-router-dom";
import { ParkedCarLink } from "../ride/ParkedCarLink";
import { useParkedCar } from "../../hooks/useParkedCar";
import { Clock } from "lucide-react";
import { Button } from "../common/Button";
import { Collapse } from "../common/Collapse";
import { SomeoneElseSheet } from "../common/SomeoneElseSheet";
import { RemoveCarSheet } from "../ride/RemoveCarSheet";
import { needsRehoming } from "../../utils/rehome";
import { useDeleteRide } from "../../hooks/useRides";
import { useRideSignup } from "../../hooks/useRideSignup";
import { whoText } from "../../utils/signup";
import { useCalendar } from "../../hooks/useCalendar";
import { useMyNames, useUsers } from "../../hooks/useUsers";
import { formatTime } from "../../utils/format";
import { formatCountdown, getRideStatus, isTimeOpen, rideLocationLabel } from "../../utils/rides";
import { toast } from "../../store/toast.store";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import { carGoal, type CarPlan } from "../../utils/carBalance";
import type { Ride } from "../../types";
import { UserAvatar } from "../common/UserAvatar";
import { SheetDanger } from "../trip/SheetDanger";
import { SheetRow, SheetRows } from "../trip/SheetRow";
import { FillInRide } from "./FillInRide";

/** "Brussels Expo, Place de Belgique, 1020" becomes "Brussels Expo": the full address is on the ride's page. */
const shortPlace = (place: string) => place.split(",")[0].trim() || place;

/** "Timo, Els en Noor" */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} en ${names[names.length - 1]}`;
}

interface RideRowProps {
  ride: Ride;
  userNames: string[];
  /** How full each car that way should leave, so its driver sees the goal (see utils/carBalance.ts). */
  plan?: CarPlan | null;
  /** The signed-in member is in this ride, as driver or passenger. */
  mine: boolean;
  expanded: boolean;
  onToggle: () => void;
  /** A driver may still take their ride back (the trip isn't over). */
  canDelete?: boolean;
  /** Its time, place or seats are being changed and not saved yet. */
  onDirty?: (dirty: boolean) => void;
}

/**
 * One ride in the Vervoer sheet: time, driver and where from on a single line,
 * with the rest (who rides along, parking, getting in or out) one tap away.
 */
export function RideRow({ ride, userNames, plan, mine, expanded, onToggle, canDelete = false, onDirty }: RideRowProps) {
  const viewer = useIsViewer();
  const [othersOpen, setOthersOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  useClockTick(); // the status (about to leave, gone) moves with the clock

  const signup = useRideSignup(ride);
  const deleteMutation = useDeleteRide();
  const { data: users = [] } = useUsers();
  const { isMine } = useMyNames();
  const { data: events = [] } = useCalendar();
  const parkedSpot = useParkedCar(ride);

  useEffect(() => { if (!expanded) setEditing(false); }, [expanded]);

  const linkedEvent = ride.linked_event_id ? events.find((e) => e.id === ride.linked_event_id) : undefined;

  function resolveName(stored: string) {
    return users.find((u) => u.name === stored || u.discord_username === stored || u.aliases?.includes(stored))?.name ?? stored;
  }

  const timeOpen = isTimeOpen(ride);
  const timed = getRideStatus(ride.departure_time);
  const { minutesUntil } = timed;
  // Without a time there is nothing to count down to; the car only goes to history after its day.
  const status = timeOpen && timed.status !== "past" ? "upcoming" : timed.status;
  const isPT = ride.is_public_transport;
  const isRecent = status === "recent";
  const isPast = status === "past";
  const canAct = !isRecent && !isPast;
  // Grey only once it has left: a full car that has not left yet is still a car people are in.
  const dim = isRecent || isPast;
  const isMyRide = isMine(ride.driver);
  const isInbound = ride.direction === "Inbound";

  const fromLabel = rideLocationLabel(ride.start_location, linkedEvent, "Onbekende locatie");
  const toLabel = rideLocationLabel(ride.end_location, linkedEvent, "Bestemming");
  const route = isInbound ? fromLabel : ride.end_location ? `Naar ${toLabel}` : `Vanaf ${fromLabel}`;
  // A car registered without a time is known by whose it is; "Onbekende locatie" says nothing.
  const routeText = timeOpen && !isPT
    ? `Auto van ${resolveName(ride.driver)}`
    : ride.start_location && ride.end_location ? `${shortPlace(fromLabel)} → ${shortPlace(toLabel)}` : route;
  // A train has no driver: whoever added it is the one who goes with it.
  const toFillIn = timeOpen && isMyRide && !viewer && !isPast;
  const resolvedPassengers = new Set(ride.passengers.map(resolveName));
  const availableToJoin = userNames.filter((n) => !resolvedPassengers.has(n));
  const otherPassengers = ride.passengers.filter((p) => p !== ride.driver).map(resolveName);
  // The driver of a car does not get out of it; they delete the ride.
  const canLeave = isPT ? ride.passengers : ride.passengers.filter((p) => p !== ride.driver);

  const passengersToRemove = canLeave.filter((p) => !isMine(p));

  const seatsText = isRecent || isPast
    ? "vertrokken"
    : isPT
      ? (ride.passengers.length === 0 ? "nog niemand mee" : `${ride.passengers.length} mee`)
      : ride.is_full ? "vol" : `${ride.seats_left} vrij`;
  // How full the car should leave is advice for its driver; a passenger only needs to know whether there is a seat.
  const goal = plan && canAct && !isPT && isMyRide ? carGoal(plan, ride.id) : null;
  // Getting in is one tap on the row itself, so a newcomer does not have to know that a row opens.
  const quickJoin = canAct && !viewer && !mine && signup.canJoinSelf && !ride.is_full;

  const who = isPT ? `Ov met ${resolveName(ride.driver)}` : timeOpen ? "Tijd volgt" : `${isMyRide ? "Jij" : resolveName(ride.driver)} rijdt`;
  const sub = toFillIn ? <span className="font-semibold text-brand-text">Vul tijd en plek in</span> : who;

  async function handleDelete() {
    try {
      await deleteMutation.mutateAsync(ride.id);
      toast("success", "Rit verwijderd.");
    } catch (e) {
      toast("error", errorText(e, "Kon de rit niet verwijderen. Probeer opnieuw."));
    }
  }

  const soon = status === "urgent" || status === "soon";
  // The driver has the names as a list, which also lets somebody in: no button for it as well.
  const listed = isMyRide && !viewer && !isPT && passengersToRemove.length > 0;
  const others = (!ride.is_full && canAct) || canLeave.length > 0;

  return (
    <>
      <SheetRow
        mine={mine}
        expanded={expanded}
        onClick={onToggle}
        lead={
          <span className={`w-[50px] shrink-0 font-display text-[23px] font-extrabold leading-none tabular-nums ${dim ? "text-ink-3" : "text-ink"}`}>
            {timeOpen ? <Clock size={20} aria-label="Tijd volgt" className="text-ink-3" /> : formatTime(ride.departure_time)}
          </span>
        }
        title={routeText}
        sub={
          <>
            {sub} · {seatsText}
            {goal && <span className={`block ${goal.met ? "" : "font-semibold text-ink"}`}>{goal.text}</span>}
          </>
        }
        // Getting in is one tap on the row itself, so a newcomer does not have to know that a row opens.
        action={quickJoin && !expanded ? <Button size="sm" loading={signup.joining} onClick={signup.joinSelf}>{signup.joinLabel}</Button> : undefined}
      >
        <Collapse open={expanded}>
          <div className="space-y-4 bg-surface px-5 pb-5 pt-3 text-[15px] text-ink">
            {(soon || (ride.action_required && !isPast)) && (
              <p className={`font-semibold ${status === "urgent" ? "text-bad" : "text-warn"}`}>
                {[soon && `Vertrekt over ${formatCountdown(minutesUntil)}`, ride.action_required && !isPast && "Actie vereist"].filter(Boolean).join(" · ")}
              </p>
            )}

            {/* The driver gets the names as a list, to free a seat when somebody cancels. */}
            {listed ? (
              <SheetRows label="Rijden mee">
                {passengersToRemove.map((name) => (
                  <SheetRow
                    key={name}
                    lead={<UserAvatar name={resolveName(name)} className="h-8 w-8 text-[10px]" />}
                    title={resolveName(name)}
                    action={
                      <button type="button" disabled={signup.pending} onClick={() => void signup.takeOut(name)} aria-label={`${resolveName(name)} uit de auto halen`} className="hit-area text-[13px] font-semibold text-brand-text hover:underline">
                        Eruit halen
                      </button>
                    }
                  />
                ))}
                {!ride.is_full && canAct && <SheetRow title="Iemand laten instappen" onClick={() => setOthersOpen(true)} />}
              </SheetRows>
            ) : (
              <p>
                {otherPassengers.length > 0
                  ? `${joinNames(otherPassengers)} ${otherPassengers.length === 1 ? "rijdt" : "rijden"} mee.`
                  : "Nog niemand rijdt mee."}
              </p>
            )}

            {/* The driver reads their own note; everybody else sees where the car was saved, and the note only until then. */}
            {!isMyRide && parkedSpot ? <ParkedCarLink spot={parkedSpot} /> : ride.parking_info ? <p>Parkeren: {ride.parking_info}</p> : null}

            {(toFillIn || editing) && <FillInRide ride={ride} onDirty={onDirty} onDone={() => setEditing(false)} />}

            <div className="space-y-2">
              {!viewer && canAct && signup.canJoinSelf && <Button className="w-full" loading={signup.joining} onClick={signup.joinSelf}>{signup.joinLabel}</Button>}
              {!viewer && canAct && signup.drivesElsewhere && <p className="text-[13px] text-ink-2">Je rijdt zelf al die kant op.</p>}
              {/* Also once the car has left: somebody who stayed behind can still be taken off it. */}
              {!viewer && signup.onRide && <Button variant="soft" className="w-full" loading={signup.leaving} onClick={signup.leaveSelf}>Uitstappen</Button>}
              <div className="flex gap-2">
                {!timeOpen && isMyRide && !viewer && canAct && !isPT && !editing && (
                  <button type="button" className="btn-soft grow whitespace-nowrap !px-3" onClick={() => setEditing(true)}>Wijzigen</button>
                )}
                {!viewer && others && !listed && <button type="button" className="btn-soft grow whitespace-nowrap !px-3" onClick={() => setOthersOpen(true)}>Voor iemand anders</button>}
                <Link to={routes.ride.view(ride.id)} className="btn-soft grow !px-3">Details</Link>
              </div>
            </div>

            {isMyRide && canDelete && canAct && !viewer && (
              <SheetDanger
                label="Rit verwijderen"
                title="Rit verwijderen?"
                message={otherPassengers.length > 0 ? `${joinNames(otherPassengers)} ${otherPassengers.length === 1 ? "verliest dan een plek" : "verliezen dan hun plek"}.` : "De rit verdwijnt voor iedereen."}
                // The passengers of a car are given another one first; that sheet asks by itself.
                direct={needsRehoming(ride, users)}
                disabled={deleteMutation.isPending}
                onConfirm={() => (needsRehoming(ride, users) ? setRemoveOpen(true) : void handleDelete())}
              />
            )}
          </div>
        </Collapse>
      </SheetRow>

      <SomeoneElseSheet
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        title="Voor iemand anders"
        subtitle={routeText}
        pending={signup.pending}
        add={ride.is_full || !canAct ? undefined : {
          title: "Instappen",
          options: availableToJoin,
          max: isPT ? undefined : ride.seats_left,
          run: signup.addOthers,
          label: (n) => (n.length === 1 ? `${n[0]} stapt in` : `${n.length} personen stappen in`),
        }}
        remove={{
          title: "Uitstappen",
          options: canLeave,
          run: signup.removeOthers,
          label: (n) => `${whoText(n)} uitstappen`,
        }}
      />
      <RemoveCarSheet rides={[ride]} open={removeOpen} onClose={() => setRemoveOpen(false)} />
    </>
  );
}
