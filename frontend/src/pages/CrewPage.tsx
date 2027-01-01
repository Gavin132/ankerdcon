import { Fragment, lazy, Suspense, useState } from "react";
import { Search, Users, X, BedDouble, Car, MapPin } from "lucide-react";
import { motion } from "framer-motion";
import { groupPeople } from "../utils/people";
import { useMyNames, useUsers } from "../hooks/useUsers";
import { useCalendar } from "../hooks/useCalendar";
import { useMeals } from "../hooks/useMeals";
import { useRides } from "../hooks/useRides";
import { useAuthStore } from "../store/auth.store";
import { useBadges } from "../hooks/useBadges";
import { useCurrentTripRoomNumbers } from "../hooks/useTripRooms";
import { buildTrip, currentTripId, tripPhase, tripRides, tripTodayKey } from "../utils/trips";
import { todayKey, toDateKey } from "../utils/date";
import { toast } from "../store/toast.store";
import { useRouteAction } from "../hooks/useRouteAction";
import { useIsViewer } from "../hooks/useIsViewer";
import { UserAvatar } from "../components/common/UserAvatar";
import { UserProfilePopup, type AnchorRect } from "../components/common/UserProfilePopup";
import { BadgeIcon } from "../components/common/BadgeIcon";
import { EmptyState } from "../components/common/EmptyState";
import { LocationPingDisplay } from "../components/common/LocationPingDisplay";
import { isPingFresh, parsePing } from "../utils/locationPing";
import { LocationPingModal } from "../components/hub/LocationPingModal";
import { ParkingSpotModal } from "../components/hub/ParkingSpotModal";
import type { User } from "../types";

const CLOSED_RECT: AnchorRect = { top: 0, left: 0, right: 0, height: 0 };

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.03 } },
};
const cardItem = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { duration: 0.18 } },
};

// Leaflet is only fetched when someone has actually shared a position.
const CrewMap = lazy(() => import("../components/crew/CrewMap"));

/** Crew tab: everyone in the group, where people are right now, and a way to share your own location. */
export function CrewPage() {
  const viewer = useIsViewer();
  const [query, setQuery] = useState("");
  const [popupUser, setPopupUser] = useState<User | null>(null);
  const [anchorRect, setAnchorRect] = useState<AnchorRect>(CLOSED_RECT);
  const [pingOpen, setPingOpen] = useState(false);
  const [parkingOpen, setParkingOpen] = useState(false);

  const { data: users = [], isLoading } = useUsers();
  const { data: calendarEvents = [] } = useCalendar();
  const { data: meals = [] } = useMeals();
  const { data: rides = [] } = useRides();
  const { data: allBadges = [] } = useBadges();
  const currentUser = useAuthStore((s) => s.currentUser);
  const roomNumbers = useCurrentTripRoomNumbers();

  const { myNames } = useMyNames();
  const tripId = currentTripId(calendarEvents, myNames);
  const currentTrip = tripId ? buildTrip(calendarEvents, tripId) : null;
  const currentTripRides = currentTrip ? tripRides(rides, meals, currentTrip) : [];
  // currentUser (from the auth store) is the Supabase auth id, but rides
  // store driver/passengers by display name — resolve it via the already-
  // loaded member list before comparing, same as popupUser's id check below.
  const currentUserName = users.find((u) => u.id === currentUser)?.name;
  // Every driver whose spot you're allowed to set: yourself, or anyone
  // you share a ride with (either direction) — mirrors the backend's own
  // check in app/routers/parking.py.
  const manageableDrivers = currentUserName
    ? [currentUserName, ...[...new Set(
        currentTripRides
          .filter((r) => !r.is_public_transport && r.driver !== currentUserName && r.passengers.includes(currentUserName))
          .map((r) => r.driver),
      )].sort((a, b) => a.localeCompare(b, "nl"))]
    : [];
  // On a day of the event, or the day of a ride you're on: before that there is no car to find back. Not only the ride's
  // own day: a car is moved, and somebody who came by themselves parks too. The button only shows while it can be
  // used; the search's action still says why not.
  const todayStr = todayKey();
  const tripIsOn = !!currentTrip && tripPhase(currentTrip) === "live" && currentTrip.participants.some((p) => myNames.includes(p));
  const canSetParkingToday = tripIsOn || currentTripRides.some((r) => {
    if (!currentUserName || !(r.driver === currentUserName || r.passengers.includes(currentUserName))) return false;
    const departed = new Date(r.departure_time.replace(" ", "T"));
    return !isNaN(departed.getTime()) && toDateKey(departed) === todayStr;
  });
  const parkingBlockedReason = !tripId
    ? "Er is nog geen evenement om een parkeerplek bij op te slaan."
    : !canSetParkingToday
      ? `Een parkeerplek opslaan kan op de dagen van ${currentTrip?.title ?? "het evenement"}, en op de dag van je rit.`
      : null;

  const openParking = () => (parkingBlockedReason ? toast("info", parkingBlockedReason) : setParkingOpen(true));
  // The global search's "Locatie delen" / "Parkeerplek opslaan" cards land here.
  useRouteAction("ping", () => setPingOpen(true));
  useRouteAction("parking", openParking);

  const sorted = [...users].sort((a, b) => a.name.localeCompare(b.name, "nl"));
  const pinged = sorted.filter((u) => isPingFresh(u.live_location_ping));
  // Of those, the ones who shared a GPS position (a text-only ping has nothing to put on a map).
  const pinned = pinged.filter((u) => parsePing(u.live_location_ping)?.lat !== undefined);
  // Weeks before an event there is nobody to find: the map waits for an event that is on, or for someone who shared anyway.
  const showWhere = pinged.length > 0 || (!!currentTrip && tripPhase(currentTrip) === "live");
  const filtered = query.trim()
    ? sorted.filter((u) => {
        const q = query.toLowerCase();
        return (
          u.name.toLowerCase().includes(q) ||
          (u.discord_username ?? "").toLowerCase().includes(q) ||
          u.aliases?.some((a) => a.toLowerCase().includes(q))
        );
      })
    : sorted;

  // On an event day the people who are there come first: those are the ones you look for.
  const todayDay = currentTrip && tripPhase(currentTrip) === "live" ? currentTrip.days.find((d) => toDateKey(d.date) === tripTodayKey(currentTrip.days)) : undefined;
  const hereNames = new Set(todayDay ? groupPeople(todayDay.ev.participants, users).flatMap((p) => (p.user ? [p.user.name] : [])) : []);
  const here = filtered.filter((u) => hereNames.has(u.name));
  const groups = here.length > 0
    ? [
        { label: `Vandaag op ${currentTrip!.title}`, members: here },
        { label: "Niet vandaag", members: filtered.filter((u) => !hereNames.has(u.name)) },
      ].filter((g) => g.members.length > 0)
    : [{ label: null, members: filtered }];

  function openPopup(u: User, e: React.MouseEvent<HTMLElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    setAnchorRect({ top: rect.top, left: rect.left, right: rect.right, height: rect.height });
    setPopupUser(u);
  }

  function getUserBadges(u: User) {
    return (u.badge_ids ?? [])
      .map((id) => allBadges.find((b) => b.id === id))
      .filter(Boolean)
      .sort((a, b) => a!.display_order - b!.display_order) as typeof allBadges;
  }

  return (
    <div className="space-y-5">

      {/* ── Waar is iedereen ─────────────────────────────────────────── */}
      {showWhere && (
      <section className="card-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3.5 pb-3">
          <p className="section-label whitespace-nowrap">Waar is iedereen</p>
          {!viewer && (
          <div className="flex flex-wrap items-center gap-2">
            {!parkingBlockedReason && (
              <button type="button" onClick={openParking} className="btn-soft px-3">
                <Car size={14} />
                Parkeerplek opslaan
              </button>
            )}
            <button
              type="button"
              onClick={() => setPingOpen(true)}
              className="btn-primary px-3"
            >
              <MapPin size={14} />
              Locatie delen
            </button>
          </div>
          )}
        </div>
        {/* Always mounted, not just when someone's pinned — the con/hotel/meal
            pins (see CrewMap) are worth showing on their own, and CrewMap
            itself renders nothing when it truly has no pin at all. */}
        <Suspense fallback={<div className="h-[280px] animate-pulse border-t border-line bg-sunken sm:h-[340px]" />}>
          <CrewMap
            users={pinned}
            allUsers={users}
            trip={currentTrip}
            meals={meals}
            rides={currentTripRides}
            onOpenProfile={(u, rect) => {
              setAnchorRect(rect);
              setPopupUser(u);
            }}
          />
        </Suspense>
        {pinged.length === 0 ? (
          <p className="border-t border-line px-4 py-3.5 text-[13px] text-ink-3">
            Nog niemand heeft laten weten waar ze zijn. De pins op de kaart zijn het evenement, het hotel, activiteiten en
            geparkeerde auto's (P).
          </p>
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {pinged.map((u) => (
              <li key={u.name}>
                <button
                  type="button"
                  onClick={(e) => openPopup(u, e)}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-sunken"
                >
                  <UserAvatar name={u.name} user={u} className="h-8 w-8 text-xs shrink-0" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{u.name}</span>
                  <LocationPingDisplay raw={u.live_location_ping} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      )}

      {/* ── Leden ──────────────────────────────────────────────────── */}
      <section className="card-surface overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-3">
          <p className="section-label">Leden</p>
          {!isLoading && (
            <span className="font-mono text-[12px] tabular-nums text-ink-3">
              {query ? `${filtered.length} van ${users.length}` : users.length}
            </span>
          )}
        </div>

        <div className="px-4 pb-3">
          <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
          <input
            id="crew-search"
            type="search"
            enterKeyHint="search"
            autoCorrect="off"
            autoCapitalize="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Zoek op naam of bijnaam…"
            aria-label="Zoek leden"
            className="input-field pl-10 pr-9"
            autoComplete="off"
          />
          {query && (
            <button
              onClick={() => setQuery("")}
              aria-label="Zoekopdracht wissen"
              className="icon-btn absolute right-1 top-1/2 -translate-y-1/2"
            >
              <X size={16} />
            </button>
          )}
          </div>
        </div>

        {isLoading ? (
          <div className="-mb-px grid grid-cols-1 border-t border-line sm:grid-cols-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex animate-pulse items-center gap-3 border-b border-line px-4 py-2.5 sm:odd:border-r">
                <div className="h-9 w-9 shrink-0 rounded-full bg-sunken" />
                <div className="flex-1 space-y-1.5">
                  <div className="h-3 w-24 rounded-md bg-sunken" />
                  <div className="h-2.5 w-16 rounded-md bg-sunken" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="border-t border-line">
            <EmptyState
              compact
              icon={<Users size={22} />}
              title={`Geen resultaten voor “${query}”`}
              action={<button onClick={() => setQuery("")} className="hit-area text-[12.5px] font-semibold text-brand-text hover:underline">Wis zoekopdracht</button>}
            />
          </div>
        ) : (
          <motion.div
            className="-mb-px grid grid-cols-1 border-t border-line sm:grid-cols-2"
            variants={container}
            initial="hidden"
            animate="show"
          >
            {groups.map((group) => (
            <Fragment key={group.label ?? "all"}>
            {group.label && (
              <h2 className="col-span-full border-b border-line bg-sunken px-4 py-2 text-[12.5px] font-semibold text-ink-2">
                {group.label} <span className="font-normal tabular-nums text-ink-3">· {group.members.length}</span>
              </h2>
            )}
            {group.members.map((u) => {
              const badges = getUserBadges(u);
              const room = roomNumbers.get(u.name.toLowerCase());
              return (
                <motion.button
                  key={u.name}
                  variants={cardItem}
                  onClick={(e) => openPopup(u, e)}
                  className="flex cursor-pointer items-center gap-3 border-b border-line px-4 py-2.5 text-left transition-colors duration-150 hover:bg-sunken sm:odd:border-r"
                >
                  <div className="relative shrink-0">
                    <UserAvatar name={u.name} user={u} className="h-9 w-9 text-sm" />
                    {isPingFresh(u.live_location_ping) && (
                      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-ok-fill ring-2 ring-surface">
                        <span className="sr-only">Locatie gedeeld</span>
                      </span>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="truncate text-[14px] font-semibold leading-tight text-ink">
                      {u.name}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      {u.discord_username && u.discord_username.toLowerCase() !== u.name.toLowerCase() && (
                        <span className="truncate text-[12px] text-ink-3">@{u.discord_username}</span>
                      )}
                      {room && (
                        <span className="flex items-center gap-1 font-mono text-[12px] text-ink-2">
                          <BedDouble size={12} />
                          {room}
                        </span>
                      )}
                    </div>
                  </div>

                  {badges.length > 0 && (
                    <div className="flex items-center gap-0.5 shrink-0">
                      {badges.slice(0, 3).map((b) => (
                        <BadgeIcon key={b.id} badge={b} size="sm" />
                      ))}
                      {badges.length > 3 && <span className="pl-0.5 text-[12px] font-semibold text-ink-3">+{badges.length - 3}</span>}
                    </div>
                  )}
                </motion.button>
              );
            })}
            </Fragment>
            ))}
          </motion.div>
        )}
      </section>

      <UserProfilePopup
        user={popupUser}
        open={popupUser !== null}
        isOwn={currentUser === popupUser?.id}
        anchorRect={anchorRect}
        onClose={() => setPopupUser(null)}
        calendarEvents={calendarEvents}
      />

      <LocationPingModal
        open={pingOpen}
        onClose={() => setPingOpen(false)}
        userNames={users.map((u) => u.name)}
      />

      {tripId && (
        <ParkingSpotModal
          open={parkingOpen}
          onClose={() => setParkingOpen(false)}
          tripId={tripId}
          manageableDrivers={manageableDrivers}
          own={currentUserName}
        />
      )}
    </div>
  );
}
