import { useEffect, useState } from "react";
import { useClockTick } from "../../hooks/useClockTick";
import { Link } from "react-router-dom";
import { ParkedCarLink } from "../ride/ParkedCarLink";
import { useParkedCar } from "../../hooks/useParkedCar";
import { AlertCircle, ChevronDown, Clock, ParkingCircle, Plus, Target, Timer, Trash2, UserMinus, Users } from "lucide-react";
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
import { MINE_CLASS } from "./mine";
import { FillInRide } from "./FillInRide";

/** The member's own ride. A deeper blue than the brand fill, so white text stays readable on it. */

const PILL = "pill";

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
}

/**
 * One ride in the Vervoer sheet: time, driver and where from on a single line,
 * with the rest (who rides along, parking, getting in or out) one tap away.
 */
export function RideRow({ ride, userNames, plan, mine, expanded, onToggle, canDelete = false }: RideRowProps) {
  const viewer = useIsViewer();
  const [othersOpen, setOthersOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  useClockTick(); // the status (about to leave, gone) moves with the clock

  const signup = useRideSignup(ride);
  const deleteMutation = useDeleteRide();
  const { data: users = [] } = useUsers();
  const { isMine } = useMyNames();
  const { data: events = [] } = useCalendar();
  const parkedSpot = useParkedCar(ride);

  useEffect(() => {
    if (!expanded) {
      setConfirmDelete(false);
      setEditing(false);
    }
  }, [expanded]);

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
  const sub = toFillIn
    ? "Vul tijd en plek in"
    : timeOpen
    ? `Tijd volgt${ride.start_location ? ` · vanaf ${shortPlace(fromLabel)}` : ""}`
    : isPT
      ? `Openbaar vervoer · met ${resolveName(ride.driver)}`
      : `${resolveName(ride.driver)} rijdt`;
  const dotCount = isPT ? 0 : ride.total_seats;
  const dotsTaken = ride.total_seats - ride.seats_left;

  const resolvedPassengers = new Set(ride.passengers.map(resolveName));
  const availableToJoin = userNames.filter((n) => !resolvedPassengers.has(n));
  const otherPassengers = ride.passengers.filter((p) => p !== ride.driver).map(resolveName);
  // The driver of a car does not get out of it; they delete the ride.
  const canLeave = isPT ? ride.passengers : ride.passengers.filter((p) => p !== ride.driver);

  const passengersToRemove = canLeave.filter((p) => !isMine(p));

  const seatsText = isRecent || isPast
    ? "Vertrokken"
    : isPT
      ? (ride.passengers.length === 0 ? "Nog niemand mee" : `${ride.passengers.length} mee`)
      : ride.is_full ? "Vol" : `${ride.seats_left} van ${ride.total_seats} vrij`;
  // How full the car should leave is advice for its driver; a passenger only needs to know whether there is a seat.
  const goal = plan && canAct && !isPT && isMyRide ? carGoal(plan, ride.id) : null;
  // Getting in is one tap on the row itself, so a newcomer does not have to know that a row opens.
  const quickJoin = canAct && !viewer && !mine && signup.canJoinSelf && !ride.is_full;

  const statusPill = status === "urgent" || status === "soon" || status === "recent";
  const statusPillClass =
    status === "urgent"
      ? "pill-bad"
      : status === "soon"
        ? "pill-warn"
        : "bg-sunken text-ink-2";

  async function handleDelete() {
    try {
      await deleteMutation.mutateAsync(ride.id);
      toast("success", "Rit verwijderd.");
    } catch {
      toast("error", "Kon de rit niet verwijderen. Probeer opnieuw.");
    }
  }

  return (
    <div className={`card-surface overflow-hidden ${isRecent || isPast ? "opacity-70" : ""}`}>
      <div className={`flex flex-wrap items-center min-[420px]:flex-nowrap ${mine ? MINE_CLASS : ""}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={`flex min-w-0 flex-1 items-center gap-4 px-4 py-4 text-left transition-colors ${quickJoin && !expanded ? "max-[419px]:basis-full max-[419px]:pb-2" : ""} ${mine ? "" : "hover:bg-sunken"}`}
      >
        <span
          className={`w-[62px] shrink-0 font-display text-[28px] font-extrabold leading-[0.95] tabular-nums ${
            mine ? "" : dim ? "text-ink-3" : "text-ink"
          }`}
        >
          {timeOpen ? <Clock size={24} aria-hidden className="opacity-60" /> : formatTime(ride.departure_time)}
        </span>
        {/* Seats sit under the route, not beside it: beside it they leave a phone no room for the place names. */}
        <span className="min-w-0 flex-1 leading-[1.35]">
          <span className={`line-clamp-2 break-words text-[14px] font-semibold ${mine ? "" : "text-ink"}`}>{routeText}</span>
          <span className={`block truncate text-[12px] ${toFillIn ? "font-semibold text-brand-text" : mine ? "text-ink-2" : "text-ink-3"}`}>{sub}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {dotCount > 0 && dotCount <= 8 && (
              <span aria-hidden className="flex gap-1">
                {Array.from({ length: dotCount }, (_, i) => (
                  <span
                    key={i}
                    className={`h-2.5 w-2.5 rounded-full border-1.5 border-current ${i < dotsTaken ? "bg-current" : "opacity-40"}`}
                  />
                ))}
              </span>
            )}
            <span className={`text-[12px] ${ride.is_full ? "font-semibold" : ""} text-ink-2`}>{seatsText}</span>
            {goal && <span className={`text-[12px] ${goal.met ? "text-ink-2" : "font-semibold text-ink"}`}>{goal.text}</span>}
          </span>
        </span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 text-ink-3 transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
      </button>
      {quickJoin && !expanded && (
        // Under the ride on a phone, so the place names keep the whole width; beside it from 420 px.
        <Button size="sm" className="mx-4 mb-4 ml-[94px] shrink-0 min-[420px]:m-0 min-[420px]:mr-4" loading={signup.joining} onClick={signup.joinSelf}>
          {signup.joinLabel}
        </Button>
      )}
      </div>

      <Collapse open={expanded}>
        <div className="mx-4 space-y-3 border-t-1.5 border-line pb-4 pt-3.5 text-[13px] text-ink-2">
          {(statusPill || (ride.action_required && !isPast)) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {statusPill && (
                <span className={`${PILL} ${statusPillClass}`}>
                  <Timer size={12} />
                  {status === "recent" ? "Vertrokken" : `Over ${formatCountdown(minutesUntil)}`}
                </span>
              )}
              {ride.action_required && !isPast && (
                <span className={`${PILL} pill-warn`}>
                  <AlertCircle size={12} className="shrink-0" />
                  Actie vereist
                </span>
              )}
            </div>
          )}

          <div className="flex items-start gap-2">
            <Users size={16} className="mt-px shrink-0 text-ink-3" />
            <span>
              {otherPassengers.length > 0
                ? `${joinNames(otherPassengers)} ${otherPassengers.length === 1 ? "rijdt" : "rijden"} mee`
                : "Nog niemand stapt in"}
            </span>
          </div>

          {goal && !goal.met && (
            <div className="flex items-start gap-2">
              <Target size={16} className="mt-px shrink-0 text-ink-3" />
              <span>{goal.why}</span>
            </div>
          )}

          {/* The driver reads their own note; everybody else sees where the car was saved, and the note only until then. */}
          {!isMyRide && parkedSpot ? (
            <div className="flex items-start gap-2">
              <ParkedCarLink spot={parkedSpot} />
            </div>
          ) : ride.parking_info ? (
            <div className="flex items-start gap-2">
              <ParkingCircle size={16} className="mt-px shrink-0 text-ink-3" />
              <span>{ride.parking_info}</span>
            </div>
          ) : null}

          {toFillIn && <FillInRide ride={ride} />}
          {!timeOpen && isMyRide && !viewer && canAct && !isPT &&
            (editing ? (
              <FillInRide ride={ride} onDone={() => setEditing(false)} />
            ) : (
              <button type="button" className="btn-soft w-full" onClick={() => setEditing(true)}>
                Rit wijzigen
              </button>
            ))}

          {/* Somebody cancels on you: their name with a way to free the seat. */}
          {isMyRide && !viewer && !isPT && passengersToRemove.length > 0 && (
            <ul className="divide-y divide-line border-y border-line">
              {passengersToRemove.map((name) => (
                <li key={name} className="flex min-h-11 items-center gap-3">
                  <span className="min-w-0 flex-1 truncate font-semibold text-ink">{resolveName(name)}</span>
                  <button
                    type="button"
                    disabled={signup.pending}
                    onClick={() => void signup.removeOthers([name])}
                    aria-label={`${resolveName(name)} uit de auto halen`}
                    className="hit-area shrink-0 text-[13px] font-semibold text-ink-2 hover:text-bad"
                  >
                    Haal eruit
                  </button>
                </li>
              ))}
            </ul>
          )}

          {canAct && !viewer && (
            <div className="space-y-2.5 pt-1">
              {signup.canJoinSelf && (
                <Button className="w-full" loading={signup.joining} onClick={signup.joinSelf}>
                  <Plus size={16} />
                  {signup.joinLabel}
                </Button>
              )}
              {signup.drivesElsewhere && <p className="text-[13px] text-ink-2">Je rijdt zelf al die kant op.</p>}
              {signup.onRide && (
                <Button variant="soft" className="w-full" loading={signup.leaving} onClick={signup.leaveSelf}>
                  <UserMinus size={16} />
                  Uitstappen
                </Button>
              )}
              <div className="flex flex-wrap gap-2">
                {(!ride.is_full || canLeave.length > 0) && (
                  <Button variant="soft" className="grow whitespace-nowrap !px-3" onClick={() => setOthersOpen(true)}>
                    <Users size={16} />
                    Voor iemand anders
                  </Button>
                )}
                <Link to={routes.ride.view(ride.id)} className="btn-soft grow px-4">
                  Details
                </Link>
              </div>

              {isMyRide && canDelete && (
                <div>
                  {confirmDelete ? (
                    <div className="space-y-1.5">
                      {/* Only for a train: the passengers of a car are given another one first. */}
                      {otherPassengers.length > 0 && (
                        <p className="text-[12px] text-bad">
                          {otherPassengers.length === 1
                            ? "Er is al iemand bij deze rit ingedeeld; die persoon verliest zijn plek."
                            : `Er zijn al ${otherPassengers.length} mensen bij deze rit ingedeeld — zij verliezen hun plek.`}
                        </p>
                      )}
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(false)}>
                          Annuleren
                        </Button>
                        <Button size="sm" variant="danger" loading={deleteMutation.isPending} onClick={handleDelete}>
                          <Trash2 size={14} /> Ja, verwijderen
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn-danger-soft w-full" onClick={() => (needsRehoming(ride) ? setRemoveOpen(true) : setConfirmDelete(true))}>
                      <Trash2 size={14} /> Rit verwijderen
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Once the car has left nobody can get in any more, but somebody who stayed behind (or got a lift
              elsewhere) can still be taken off it. */}
          {!canAct && !viewer && (signup.onRide || canLeave.length > 0) && (
            <div className="space-y-2.5 pt-1">
              {signup.onRide && (
                <Button variant="soft" className="w-full" loading={signup.leaving} onClick={signup.leaveSelf}>
                  <UserMinus size={16} />
                  Uitstappen
                </Button>
              )}
              <div className="flex flex-wrap gap-2">
                {canLeave.length > 0 && (
                  <Button variant="soft" className="grow whitespace-nowrap !px-3" onClick={() => setOthersOpen(true)}>
                    <Users size={16} />
                    Voor iemand anders
                  </Button>
                )}
                <Link to={routes.ride.view(ride.id)} className="btn-soft grow px-4">
                  Details
                </Link>
              </div>
            </div>
          )}

          {!(canAct && !viewer) && !(!viewer && (signup.onRide || canLeave.length > 0)) && (
            <div className="flex">
              <Link to={routes.ride.view(ride.id)} className="btn-soft shrink-0 px-4">
                Details
              </Link>
            </div>
          )}
        </div>
      </Collapse>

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
    </div>
  );
}
