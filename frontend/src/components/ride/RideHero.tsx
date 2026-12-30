import { Link } from "react-router-dom";
import type { useRideSignup } from "../../hooks/useRideSignup";
import { Clock, Timer, CalendarDays, MapPin, Users, Utensils, Plus, UserMinus, AlertCircle } from "lucide-react";
import { UserAvatar } from "../common/UserAvatar";
import { HeroActions, HeroChip, HeroButton, heroChipClass } from "../common/HeroActions";
import { HeroPeople } from "../common/HeroPeople";
import { useIsViewer } from "../../hooks/useIsViewer";
import { ridersOf } from "../../utils/rehome";
import { findUser } from "../../utils/people";
import { formatDateTime } from "../../utils/format";
import { isTimeOpen, getRideStatus, formatCountdown, rideLocationLabel, rideVehicleIcon } from "../../utils/rides";
import { routes } from "../../config/routes";
import type { CalendarEvent, Meal, Ride, User } from "../../types";

interface RideHeroProps {
  ride: Ride;
  linkedEvent?: CalendarEvent;
  linkedMeal?: Meal;
  users: User[];
  /** Omit both on a Restaurant-direction ride — that one has its own
   * multi-driver sign-up flow instead of a simple claim/leave. */
  signup?: ReturnType<typeof useRideSignup>;
  onOthersClick?: () => void;
}

/** Flat ink hero for a ride: chips, the route in the display face, the driver, and the sign-up row. */
export function RideHero({ ride, linkedEvent, linkedMeal, users, signup, onOthersClick }: RideHeroProps) {
  const viewer = useIsViewer();
  const { status, minutesUntil } = getRideStatus(ride.departure_time);
  const isPT = ride.is_public_transport;
  const isRecent = status === "recent";
  const isPast = status === "past";

  const isInbound = ride.direction === "Inbound";
  const isRestaurant = ride.direction === "Restaurant";
  const fromLabel = rideLocationLabel(ride.start_location, linkedEvent, "Nog niet bekend");
  // A restaurant ride's destination is always the linked meal's own location —
  // there's no separate "end_location" input for these, so derive it here
  // instead of falling back to a generic placeholder.
  const toLabel = isRestaurant
    ? linkedMeal?.location || "Onbekende locatie"
    : rideLocationLabel(ride.end_location, linkedEvent, isInbound ? "Con locatie" : "Bestemming");
  const toIsPlaceholder = isRestaurant ? !linkedMeal?.location : !ride.end_location;
  // A restaurant ride has no route: it is "the way to the meal". The meal is the title, its place a small line under it.
  const restaurantTitle = linkedMeal?.meal_name ?? ride.start_location;
  const restaurantPlace = linkedMeal?.location || ride.start_location;

  const { Icon: TransportIcon } = rideVehicleIcon(ride.driver, users, isPT);

  // A viewer (read-only member) sees who is in the car, but gets no buttons.
  const canAct = status !== "recent" && status !== "past" && !viewer;
  // After departure nobody can get in any more, but a passenger can still be taken off the car.
  const canLeaveNow = !viewer && !!signup && (signup.onRide || ride.passengers.some((p) => p !== ride.driver));
  const showSignup = !isRestaurant && !!signup && (ride.passengers.length > 0 || canAct);
  const hasOthers = !ride.is_full || ride.passengers.some((p) => p !== ride.driver);

  // One status chip at a time, the most pressing first: leaving now > leaving soon > gone > something to do.
  const statusChip: { tone: "neutral" | "warn" | "bad"; icon: React.ReactNode; text: string } | null =
    status === "urgent"
      ? { tone: "bad", icon: <Timer size={12} />, text: `Vertrekt over ${formatCountdown(minutesUntil)}!` }
      : status === "soon"
        ? { tone: "warn", icon: <Timer size={12} />, text: `Vertrekt over ${formatCountdown(minutesUntil)}` }
        : isRecent || isPast
          ? { tone: "neutral", icon: <Clock size={12} />, text: "Vertrokken" }
          : ride.action_required && !isPast
            ? { tone: "warn", icon: <AlertCircle size={12} />, text: "Actie vereist" }
            : null;

  return (
    <section
      className={`overflow-hidden rounded-hero border-2 border-outline bg-hero text-hero-ink ${isRecent || isPast ? "opacity-80" : ""}`}
    >
      <div className="px-5 py-5 sm:px-7 sm:py-6">
        {/* Chips: what it belongs to, which way, when, and at most one status. */}
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {linkedMeal && (
            <Link to={routes.meal.view(linkedMeal.id)} className={`hit-area ${heroChipClass()} transition-colors hover:bg-hero-ink/20`}>
              <Utensils size={12} />
              {linkedMeal.meal_name}
            </Link>
          )}
          {linkedEvent && !linkedMeal && (
            <Link to={routes.event.view(linkedEvent.id)} className={`hit-area ${heroChipClass()} transition-colors hover:bg-hero-ink/20`}>
              <CalendarDays size={12} />
              {linkedEvent.event_name}
            </Link>
          )}
          {/* A restaurant ride with its meal already says what it is; the chip is for one without. */}
          {!(isRestaurant && linkedMeal) && (
            <HeroChip>
              <TransportIcon size={12} />
              {isPT ? "Openbaar vervoer" : isInbound ? "Heen" : ride.direction === "Outbound" ? "Terug" : "Restaurant"}
            </HeroChip>
          )}
          <HeroChip className="normal-case tracking-normal">
            <Clock size={12} />
            {isTimeOpen(ride) ? "Tijd volgt" : formatDateTime(ride.departure_time)}
          </HeroChip>
          {!isPT && !isRestaurant && !isRecent && !isPast && !ride.is_full && (
            <HeroChip>
              <Users size={12} />
              {`${ride.seats_left} ${ride.seats_left === 1 ? "plek" : "plekken"} vrij`}
            </HeroChip>
          )}
          {statusChip && (
            <HeroChip tone={statusChip.tone}>
              {statusChip.icon}
              {statusChip.text}
            </HeroChip>
          )}
        </div>

        {isRestaurant ? (
          <div className="min-w-0">
            <h1 className="line-clamp-3 break-words font-display text-[30px] font-extrabold uppercase leading-[0.95] tracking-[0.005em] text-hero-ink sm:line-clamp-none sm:text-[42px]">
              {restaurantTitle}
            </h1>
            {restaurantPlace !== restaurantTitle && (
              <p className="mt-2 flex items-start gap-1.5 text-sm leading-snug text-hero-ink/75">
                <MapPin size={14} className="mt-[3px] shrink-0" />
                {restaurantPlace}
              </p>
            )}
          </div>
        ) : (
          // Route: from (small) → to (title)
          <div className="grid grid-cols-[12px_minmax(0,1fr)] gap-x-3">
            <i aria-hidden className="mt-[5px] block h-[11px] w-[11px] rounded-full border-2 border-hero-ink" />
            <div className="min-w-0">
              <p className="label-quiet text-hero-ink/70">Van</p>
              <p className="truncate text-[15px] font-semibold text-hero-ink/90">{fromLabel}</p>
            </div>
            <i aria-hidden className="ml-[4.5px] my-1 block h-4 w-0.5 bg-hero-ink/25" />
            <span aria-hidden />
            <i aria-hidden className="mt-[5px] block h-[11px] w-[11px] rounded-full border-2 border-hero-ink bg-hero-ink" />
            <div className="min-w-0">
              <p className="label-quiet text-hero-ink/70">Naar</p>
              <h1
                className={`line-clamp-3 break-words font-display font-extrabold uppercase leading-[0.95] tracking-[0.005em] sm:line-clamp-none ${
                  toIsPlaceholder ? "text-[26px] text-hero-ink/70 sm:text-[30px]" : "text-[30px] text-hero-ink sm:text-[42px]"
                }`}
              >
                {toLabel}
              </h1>
            </div>
          </div>
        )}

        {/* Driver (a restaurant ride has several cars, listed below) */}
        {!isPT && !isRestaurant && ride.driver && (
          <div className="mt-5 flex items-center gap-2.5">
            <UserAvatar
              name={ride.driver}
              user={findUser(users, ride.driver)}
              className="h-9 w-9 text-xs !border-hero"
            />
            <div className="leading-tight">
              <p className="label-quiet text-hero-ink/70">Bestuurder</p>
              <p className="text-sm font-semibold text-hero-ink">{ride.driver}</p>
            </div>
          </div>
        )}

        {/* Passengers + sign-up */}
        {showSignup && (
          <HeroPeople names={isPT ? ride.passengers : ridersOf(ride, users)} singular="meerijder" plural="meerijders">
            {(canAct || canLeaveNow) && (
              <HeroActions>
                {canAct && hasOthers && (
                  <HeroButton quiet onClick={onOthersClick}>
                    <Users size={14} /> {signup.isDriver ? "Iemand toevoegen" : "Iemand anders"}
                  </HeroButton>
                )}
                {!canAct && canLeaveNow && (
                  <HeroButton quiet onClick={onOthersClick}>
                    <Users size={14} /> Voor iemand anders
                  </HeroButton>
                )}
                {signup.onRide && (
                  <HeroButton quiet disabled={signup.leaving} onClick={signup.leaveSelf}>
                    <UserMinus size={14} /> Uitstappen
                  </HeroButton>
                )}
                {canAct && signup.canJoinSelf && (
                  <HeroButton disabled={signup.joining} onClick={signup.joinSelf}>
                    <Plus size={14} /> {signup.joinLabel}
                  </HeroButton>
                )}
                {canAct && ride.is_full && <p className="text-xs text-hero-ink/75">Deze rit zit vol</p>}
              </HeroActions>
            )}
          </HeroPeople>
        )}
      </div>
    </section>
  );
}
