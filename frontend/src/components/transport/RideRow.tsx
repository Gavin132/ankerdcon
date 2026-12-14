import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, ParkingCircle, Plus, Timer, Trash2, UserMinus, Users } from "lucide-react";
import { Button } from "../common/Button";
import { Collapse } from "../common/Collapse";
import { NamePicker } from "../common/NamePicker";
import { useClaimSeat, useDeleteRide, useLeaveSeat } from "../../hooks/useRides";
import { useCalendar } from "../../hooks/useCalendar";
import { useCurrentUser, useMyNames, useUsers } from "../../hooks/useUsers";
import { formatTime } from "../../utils/format";
import { formatCountdown, getRideStatus, isTimeOpen, rideLocationLabel } from "../../utils/rides";
import { toast } from "../../store/toast.store";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import type { CarGuidance } from "../../utils/carBalance";
import type { Ride } from "../../types";
import { MINE_CLASS } from "./mine";
import { FillInRide } from "./FillInRide";

/** The member's own ride. A deeper blue than the brand fill, so white text stays readable on it. */

const PILL = "pill";

/** "Brussels Expo, Place de Belgique, 1020" becomes "Brussels Expo": the full address is on the ride's page. */
const shortPlace = (place: string) => place.split(",")[0].trim() || place;

const rangeText = (g: CarGuidance) => (g.low === g.high ? `${g.low}` : `${g.low}–${g.high}`);

/** "Timo, Els en Noor" */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} en ${names[names.length - 1]}`;
}

/** Says how many this car should leave with, and whether it is on course. Advice only. */
function LoadPill({ guidance: g }: { guidance: CarGuidance }) {
  const tone =
    g.status === "short"
      ? "pill-warn"
      : g.status === "ok"
        ? "pill-ok"
        : "bg-sunken text-ink-2";
  const text =
    g.status === "short"
      ? `Nog ${g.low - g.load} erbij · liefst ${rangeText(g)} in de auto`
      : g.status === "ok"
        ? `Vol genoeg · liefst ${rangeText(g)} in de auto`
        : `Voller dan nodig · liefst ${rangeText(g)}`;
  return (
    <span title="Zo vol moet deze auto vertrekken, zodat niemand achterblijft" className={`${PILL} ${tone}`}>
      <Users size={12} className="shrink-0" />
      {text}
    </span>
  );
}

interface RideRowProps {
  ride: Ride;
  userNames: string[];
  /** How full this car should leave (see utils/carBalance.ts). */
  guidance?: CarGuidance;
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
export function RideRow({ ride, userNames, guidance, mine, expanded, onToggle, canDelete = false }: RideRowProps) {
  const viewer = useIsViewer();
  const [action, setAction] = useState<"claim" | "leave" | null>(null);
  const [claimNames, setClaimNames] = useState<string[]>([]);
  const [leaveNames, setLeaveNames] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editing, setEditing] = useState(false);
  const [, tick] = useState(0);

  const claimMutation = useClaimSeat();
  const leaveMutation = useLeaveSeat();
  const deleteMutation = useDeleteRide();
  const { data: users = [] } = useUsers();
  const { data: me } = useCurrentUser();
  const { isMine } = useMyNames();
  const { data: events = [] } = useCalendar();

  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!expanded) {
      setAction(null);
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
  const dim = ride.is_full || isRecent || isPast;
  const isMyRide = isMine(ride.driver);
  const isInbound = ride.direction === "Inbound";

  const fromLabel = rideLocationLabel(ride.start_location, linkedEvent, "Onbekende locatie");
  const toLabel = rideLocationLabel(ride.end_location, linkedEvent, "Bestemming");
  const route = isInbound ? fromLabel : ride.end_location ? `Naar ${toLabel}` : `Vanaf ${fromLabel}`;
  // A car registered without a time is known by whose it is; "Onbekende locatie" says nothing.
  const routeText = timeOpen && !isPT
    ? `Auto van ${resolveName(ride.driver)}`
    : ride.start_location && ride.end_location ? `${shortPlace(fromLabel)} → ${shortPlace(toLabel)}` : route;
  const sub = timeOpen
    ? `Tijd volgt${ride.start_location ? ` · vanaf ${shortPlace(fromLabel)}` : ""}`
    : `${resolveName(ride.driver)} rijdt`;
  const dotCount = isPT ? 0 : ride.total_seats;
  const dotsTaken = ride.total_seats - ride.seats_left;

  const resolvedPassengers = new Set(ride.passengers.map(resolveName));
  const availableToJoin = userNames.filter((n) => !resolvedPassengers.has(n));
  const otherPassengers = ride.passengers.filter((p) => p !== ride.driver).map(resolveName);
  // The driver of a car does not get out of it; they delete the ride.
  const canLeave = isPT ? ride.passengers : ride.passengers.filter((p) => p !== ride.driver);

  const seatsText = isPT ? `${ride.passengers.length} mee` : ride.is_full ? "Vol" : `${ride.seats_left} vrij`;
  // Collapsed, a row only says "2 vrij" / "Vol"; the goal shows when the car is short of it. "On course" is in the
  // expanded part (LoadPill).
  const goalText = guidance && canAct && !isPT && guidance.status === "short" ? `liefst ${rangeText(guidance)}` : null;
  const goalTone = "text-warn";

  const statusPill = status === "urgent" || status === "soon" || status === "recent";
  const statusPillClass =
    status === "urgent"
      ? "pill-bad"
      : status === "soon"
        ? "pill-warn"
        : "bg-sunken text-ink-2";

  function openAction(next: "claim" | "leave") {
    const myName = me?.name;
    setAction(next);
    setClaimNames(next === "claim" && myName && availableToJoin.includes(myName) ? [myName] : []);
    const mineStored = myName ? ride.passengers.find((p) => resolveName(p) === myName) : undefined;
    setLeaveNames(next === "leave" && mineStored ? [mineStored] : []);
  }

  async function handleClaim() {
    if (claimNames.length === 0) return;
    try {
      await claimMutation.mutateAsync({ id: ride.id, payload: { user_names: claimNames } });
      setClaimNames([]);
      setAction(null);
      toast("success", claimNames.length === 1 ? `${claimNames[0]} staat in de rit!` : `${claimNames.length} personen staan in de rit!`);
    } catch {
      toast("error", "Kon plek niet claimen. Probeer opnieuw.");
    }
  }

  async function handleLeave() {
    if (leaveNames.length === 0) return;
    try {
      await leaveMutation.mutateAsync({ id: ride.id, payload: { user_names: leaveNames } });
      setLeaveNames([]);
      setAction(null);
      toast("success", leaveNames.length === 1 ? `${leaveNames[0]} is uitgestapt.` : `${leaveNames.length} personen uitgestapt.`);
    } catch {
      toast("error", "Kon je niet uitschrijven.");
    }
  }

  async function handleDelete() {
    try {
      await deleteMutation.mutateAsync(ride.id);
      toast("success", "Rit verwijderd.");
    } catch {
      toast("error", "Kon de rit niet verwijderen. Probeer opnieuw.");
    }
  }

  const names = action === "claim" ? claimNames : leaveNames;
  const detailsLink = (
    <Link to={routes.ride.view(ride.id)} className="btn-primary shrink-0 px-4">
      Details
    </Link>
  );

  return (
    <div className={`card-surface overflow-hidden ${isRecent || isPast ? "opacity-70" : ""}`}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        className={`flex w-full items-center gap-4 px-4 py-4 text-left transition-colors ${mine ? MINE_CLASS : "hover:bg-sunken"}`}
      >
        <span
          className={`w-[62px] shrink-0 font-display text-[28px] font-extrabold leading-[0.95] tabular-nums ${
            mine ? "" : dim ? "text-ink-3" : "text-ink"
          }`}
        >
          {timeOpen ? "--:--" : formatTime(ride.departure_time)}
        </span>
        {/* Seats sit under the route, not beside it: beside it they leave a phone no room for the place names. */}
        <span className="min-w-0 flex-1 leading-[1.35]">
          <span className={`line-clamp-2 break-words text-[14px] font-semibold ${mine ? "" : "text-ink"}`}>{routeText}</span>
          <span className={`block truncate text-[12px] ${mine ? "text-ink-2" : "text-ink-3"}`}>{sub}</span>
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
            {/* Opened, the pill below says the same. */}
            {goalText && !expanded && <span className={`text-[12px] font-semibold ${mine ? "text-ink" : goalTone}`}>{goalText}</span>}
          </span>
        </span>
      </button>

      <Collapse open={expanded}>
        <div className="mx-4 space-y-3 border-t-1.5 border-line pb-4 pt-3.5 text-[13px] text-ink-2">
          {((guidance && canAct && !isPT) || statusPill || (ride.action_required && !isPast)) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {guidance && canAct && !isPT && <LoadPill guidance={guidance} />}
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

          {timeOpen && isMyRide && !viewer && !isPast && <FillInRide ride={ride} />}
          {!timeOpen && isMyRide && !viewer && canAct && !isPT &&
            (editing ? (
              <FillInRide ride={ride} onDone={() => setEditing(false)} />
            ) : (
              <button type="button" className="btn-tonal w-full" onClick={() => setEditing(true)}>
                Vertrek wijzigen
              </button>
            ))}

          {ride.parking_info && (
            <div className="flex items-start gap-2">
              <ParkingCircle size={16} className="mt-px shrink-0 text-ink-3" />
              <span>{ride.parking_info}</span>
            </div>
          )}

          {canAct && !viewer && (
            <div className="space-y-2.5 pt-1">
              {action ? (
                <>
                  {action === "claim" ? (
                    <NamePicker
                      multiple
                      options={availableToJoin}
                      value={claimNames}
                      onChange={setClaimNames}
                      maxSelect={isPT ? undefined : ride.seats_left}
                      color="sky"
                    />
                  ) : (
                    <NamePicker multiple options={canLeave} value={leaveNames} onChange={setLeaveNames} color="rose" />
                  )}
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setAction(null)}>
                      Annuleren
                    </Button>
                    <Button
                      size="sm"
                      variant={action === "leave" ? "danger" : "primary"}
                      className="min-w-0 flex-1"
                      loading={action === "claim" ? claimMutation.isPending : leaveMutation.isPending}
                      disabled={names.length === 0}
                      onClick={action === "claim" ? handleClaim : handleLeave}
                    >
                      {action === "claim" ? <Plus size={16} /> : <UserMinus size={16} />}
                      {names.length === 0
                        ? "Selecteer een naam"
                        : action === "claim"
                          ? names.length === 1 ? `${names[0]} stapt in` : `${names.length} personen stappen in`
                          : names.length === 1 ? `${names[0]} uitstappen` : `${names.length} personen uitstappen`}
                    </Button>
                  </div>
                </>
              ) : (
                // Getting in has the whole width; the quieter two share the row under it.
                <div className="grid grid-cols-2 gap-2">
                  {!ride.is_full && (
                    <Button className="col-span-2" onClick={() => openAction("claim")}>
                      <Plus size={16} />
                      {isMyRide && !isPT ? "Iemand toevoegen" : "Stap in"}
                    </Button>
                  )}
                  {canLeave.length > 0 && (
                    <Button className="min-w-0 !px-2 [&>svg]:shrink-0" onClick={() => openAction("leave")}>
                      <UserMinus size={16} />
                      Uitstappen
                    </Button>
                  )}
                  <Link to={routes.ride.view(ride.id)} className={`btn-primary px-4 ${canLeave.length > 0 ? "" : "col-span-2"}`}>
                    Details
                  </Link>
                </div>
              )}

              {isMyRide && canDelete && !action && (
                <div>
                  {confirmDelete ? (
                    <div className="space-y-1.5">
                      {otherPassengers.length > 0 && (
                        <p className="text-[12px] text-bad">
                          {otherPassengers.length === 1
                            ? "Er is al iemand bij deze rit ingedeeld — die persoon verliest zijn plek."
                            : `Er zijn al ${otherPassengers.length} mensen bij deze rit ingedeeld — zij verliezen hun plek.`}
                        </p>
                      )}
                      <div className="flex items-center gap-1.5">
                        <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(false)}>
                          Annuleren
                        </Button>
                        <Button size="sm" variant="danger" loading={deleteMutation.isPending} onClick={handleDelete}>
                          <Trash2 size={14} /> Zeker weten?
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <button type="button" className="btn-danger-soft w-full" onClick={() => setConfirmDelete(true)}>
                      <Trash2 size={14} /> Rit verwijderen
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {!(canAct && !viewer) && <div className="flex">{detailsLink}</div>}
        </div>
      </Collapse>
    </div>
  );
}
