import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { Search, X, CalendarDays, Car, Utensils, Sparkles, Users, Zap, MapPin, BedDouble, Camera, Wallet, Bell, Settings, Ticket, Info } from "lucide-react";
import { useCalendar, useHotelRooms } from "../../hooks/useCalendar";
import { useRides } from "../../hooks/useRides";
import { useMeals } from "../../hooks/useMeals";
import { useCosplays } from "../../hooks/useCosplays";
import { useExpenses } from "../../hooks/useExpenses";
import { useMyNames, useUsers } from "../../hooks/useUsers";
import { UserAvatar } from "../common/UserAvatar";
import { EmptyState } from "../common/EmptyState";
import { routes } from "../../config/routes";
import { isBeforeToday } from "../../utils/date";
import { formatAmount, formatDayShort } from "../../utils/format";
import { rideSearchTitle } from "../../utils/rideSearch";
import { buildTrip, buildTrips, cosplayTripId, currentTripId, isTripOver, justOver, tripPhase, type TripTabId } from "../../utils/trips";
import { mealCategory } from "../../utils/mealCategory";
import { roomPhrase } from "../../utils/rooms";
import { searchRooms, searchSections, type SectionId } from "../../utils/searchSections";
import { matchesText, searchWords } from "../../utils/textMatch";
import { matchSearchActions, type SearchActionId } from "../../utils/searchActions";
import type { RouteActionState } from "../../hooks/useRouteAction";
import { useBackClose } from "../../hooks/useBackClose";

interface ResultRow {
  key: string;
  title: string;
  subtitle: string;
  to: string;
  /** Asks the page it lands on to open something (see `useRouteAction`). */
  state?: RouteActionState;
  /** Overrides the group's icon, for rows that each mean something different. */
  icon?: typeof CalendarDays;
}

const ACTION_ICONS: Record<SearchActionId, typeof CalendarDays> = {
  ping: MapPin,
  parking: Car,
  ride: Car,
  meal: Utensils,
  cosplay: Sparkles,
  photos: Camera,
  finance: Wallet,
  settings: Settings,
  notifications: Bell,
};

const SECTION_ICONS: Record<SectionId, typeof CalendarDays> = {
  hotel: BedDouble, ticket: Ticket, info: Info, address: MapPin, transport: Car, costs: Wallet, cosplay: Sparkles, photos: Camera, activities: Utensils,
};
/** The sheet a part of the event opens; the others are on the page itself. */
const SECTION_TAB: Partial<Record<SectionId, TripTabId>> = { hotel: "rooms", transport: "transport", cosplay: "cosplay", photos: "photos" };

interface ResultGroup {
  label: string;
  icon: typeof CalendarDays;
  rows: ResultRow[];
}

const MAX_PER_GROUP = 6;

function resolveDriverName(driver: string, users: { name: string; discord_username?: string; aliases?: string[] }[]) {
  return users.find((u) => u.name === driver || u.discord_username === driver || u.aliases?.includes(driver))?.name ?? driver;
}

/**
 * Full-screen search over everything already loaded into the app: trips and their parts (hotel, ticket, info),
 * rides, activiteiten, cosplays, expenses and crew, filtered client-side against the query caches the rest of
 * the app keeps warm. Only the rooms of your next hotel trip may still have to be fetched when it opens.
 *
 * Besides data it finds things to *do* ("Acties": ping your location, make a
 * ride…). Those that belong to a trip act on the current one — the same trip the
 * Event tab opens on — and say so under the card, so it is never a surprise
 * which event a new ride or meal ends up on.
 */
/** What the empty search offers to try: things people look for, each of which has a card of its own. */
const EXAMPLES = ["Mijn kamer", "Ticket", "Locatie delen", "Parkeerplek opslaan"];

export function GlobalSearch({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const { data: meals = [] } = useMeals();
  const { data: cosplays = [] } = useCosplays();
  const { data: users = [] } = useUsers();
  const { myNames } = useMyNames();

  const { data: expenses = [] } = useExpenses();

  // The events a search is about: the ones ahead that you go to, soonest first, else the one the Event tab opens on.
  const { currentTrip, ahead } = useMemo(() => {
    const tripId = currentTripId(events, myNames);
    const currentTrip = tripId ? buildTrip(events, tripId) : null;
    const mine = buildTrips(events).filter((t) => !isTripOver(t) && t.participants.some((p) => myNames.includes(p)));
    return { currentTrip, ahead: mine.length > 0 ? mine : currentTrip ? [currentTrip] : [] };
  }, [events, myNames]);
  const hotelTrip = ahead.find((t) => t.isHotel);
  const hotelDay = hotelTrip?.days.find((d) => d.ev.is_hotel)?.ev;
  const { data: rooms = [] } = useHotelRooms(hotelDay?.id ?? "", { enabled: open && !!hotelDay });

  const groups = useMemo<ResultGroup[]>(() => {
    const words = searchWords(query);
    if (words.length === 0) return [];
    const exact = search(false);
    // A typing slip is only forgiven when nothing was found as typed, so it never adds noise to a good search.
    return exact.length > 0 ? exact : search(true);

    function search(loose: boolean): ResultGroup[] {
    const matches = (...fields: (string | null | undefined)[]) => matchesText(words, fields, { loose });
    const trips = buildTrips(events).filter((t) => matches(t.title, t.location));
    const eventName = (id: string | null | undefined) => events.find((e) => e.id === id)?.event_name;
    // Old rides would bury the ones that matter: only today and later are found here.
    // The event narrows a search ("sam brussel"), but its name alone is not a search for all of its rides.
    const rideRows = rides.filter((r) =>
      !isBeforeToday(r.departure_time) && !matches(eventName(r.linked_event_id)) &&
      matches(resolveDriverName(r.driver, users), r.start_location, r.end_location, eventName(r.linked_event_id)),
    );
    const mealRows = meals.filter((m) => matches(m.meal_name, m.location, mealCategory(m).name));
    const cosplayRows = cosplays.filter((c) => matches(c.character_name, c.series, c.user_name));
    const crewRows = users.filter((u) => u.id && matches(u.name, u.discord_username, ...(u.aliases ?? [])));
    const expenseRows = expenses.filter((e) => matches(e.description)).sort((a, b) => b.date.localeCompare(a.date));

    const out: ResultGroup[] = [];

    // The parts of an event ("hotel", "ticket", "lockers"), with the answer under it where it fits.
    const justBeen = justOver(events, myNames);
    const sections = [...ahead, ...(justBeen ? [justBeen] : [])]
      .flatMap((t) => searchSections(words, t, { rooms: t.id === hotelTrip?.id ? rooms : [], myNames, loose }));
    const roomHits = hotelTrip ? searchRooms(words, rooms, users, loose) : [];
    if (sections.length || roomHits.length) {
      out.push({
        label: "Op het evenement",
        icon: CalendarDays,
        rows: [
          ...sections.map(({ id, trip, title, subtitle }) => ({
            key: `section-${trip.id}-${id}`,
            title: `${title} · ${trip.title}`,
            subtitle,
            to: id === "costs" ? routes.tripExpenses.view(trip.id) : routes.trip.view(trip.id, SECTION_TAB[id] ?? "overview"),
            state: id === "ticket" ? { action: "openTicket" as const } : id === "info" ? { action: "openInfo" as const } : undefined,
            icon: SECTION_ICONS[id],
          })),
          ...roomHits.map(({ room, people }) => ({
            key: `room-${room.id}`,
            title: roomPhrase(room).replace(/^./, (c) => c.toUpperCase()),
            subtitle: [people.join(", "), hotelTrip!.title].filter(Boolean).join(" · "),
            to: routes.trip.view(hotelTrip!.id, "rooms"),
            icon: BedDouble,
          })),
        ].slice(0, MAX_PER_GROUP),
      });
    }

    // Each action is done on the first event that has it: a concert has no cosplay, but the con after it does.
    const con = ahead.find((t) => t.hasCon) ?? null;
    // Photos are of what is on or has just been, not of what is still to come.
    const photoTrip = ahead.find((t) => tripPhase(t) === "live") ?? justBeen ?? currentTrip;
    const tripFor = (id: SearchActionId) => (id === "cosplay" ? con : id === "photos" ? photoTrip : currentTrip);
    const actions = matchSearchActions(query, {
      hasTrip: !!currentTrip,
      tripOver: currentTrip ? isTripOver(currentTrip) : false,
      hasCon: !!con,
    }, loose);
    const shownActions = sections.some((s) => s.id === "photos") ? actions.filter((a) => a.id !== "photos") : actions;
    if (shownActions.length) {
      out.push({
        label: "Acties",
        icon: Zap,
        rows: shownActions.map((a) => {
          const trip = tripFor(a.id);
          let to: string = routes.finance;
          if (a.id === "ping" || a.id === "parking") to = routes.crew;
          else if (a.id === "settings") to = routes.settings;
          else if (a.id === "notifications") to = routes.notifications;
          else if (trip) {
            to =
              a.id === "ride" ? routes.trip.view(trip.id, "transport")
              : a.id === "meal" ? routes.trip.view(trip.id)
              : a.id === "cosplay" ? routes.trip.view(trip.id, "cosplay")
              : a.id === "photos" ? routes.trip.view(trip.id, "photos")
              : routes.finance;
          }
          return {
            key: `action-${a.id}`,
            title: a.label,
            subtitle: `${a.hint}${a.needsTrip && trip ? ` · ${trip.title}` : ""}`,
            to,
            state: a.route ? { action: a.route } : undefined,
            icon: ACTION_ICONS[a.id],
          };
        }),
      });
    }

    if (trips.length) {
      out.push({
        label: "Evenementen",
        icon: CalendarDays,
        rows: trips.slice(0, MAX_PER_GROUP).map((t) => ({
          key: t.id,
          title: t.title,
          subtitle: [t.dateRange, t.location].filter(Boolean).join(" · "),
          to: routes.trip.view(t.id),
        })),
      });
    }
    if (rideRows.length) {
      out.push({
        label: "Ritten",
        icon: Car,
        rows: rideRows.slice(0, MAX_PER_GROUP).map((r) => ({
          key: r.id,
          title: rideSearchTitle(r, meals, resolveDriverName(r.driver, users)),
          // A driver has a ride there and one back: the day and the event tell them apart.
          subtitle: [formatDayShort(r.departure_time), eventName(r.linked_event_id), [r.start_location, r.end_location].filter(Boolean).join(" → ")].filter(Boolean).join(" · "),
          to: routes.ride.view(r.id),
        })),
      });
    }
    if (mealRows.length) {
      out.push({
        label: "Activiteiten",
        icon: Utensils,
        rows: mealRows.slice(0, MAX_PER_GROUP).map((m) => ({
          key: m.id,
          title: m.meal_name,
          subtitle: m.location,
          to: routes.meal.view(m.id),
        })),
      });
    }
    if (cosplayRows.length) {
      out.push({
        label: "Cosplays",
        icon: Sparkles,
        rows: cosplayRows
          .map((c) => {
            // A concert has no Cosplay sheet, so a cosplay linked only to one is not offered.
            const tripId = cosplayTripId(events, c.linked_event_ids);
            return tripId
              ? {
                  key: c.id,
                  title: c.character_name,
                  subtitle: [c.series, c.user_name].filter(Boolean).join(" · "),
                  to: routes.trip.view(tripId, "cosplay"),
                }
              : null;
          })
          .filter((r): r is ResultRow => r !== null)
          .slice(0, MAX_PER_GROUP),
      });
    }
    if (expenseRows.length) {
      out.push({
        label: "Uitgaven",
        icon: Wallet,
        rows: expenseRows.slice(0, MAX_PER_GROUP).map((e) => ({
          key: e.id,
          title: e.description,
          subtitle: [formatAmount(e.amount, e.currency), `betaald door ${resolveDriverName(e.paid_by, users)}`, eventName(e.linked_event_id)].filter(Boolean).join(" · "),
          to: routes.expense.view(e.id),
        })),
      });
    }
    if (crewRows.length) {
      out.push({
        label: "Crew",
        icon: Users,
        rows: crewRows.slice(0, MAX_PER_GROUP).map((u) => ({
          key: u.id!,
          title: u.name,
          subtitle: u.discord_username ? `@${u.discord_username}` : "",
          to: routes.profile.view(u.id!),
        })),
      });
    }
    return out.filter((g) => g.rows.length > 0);
    }
  }, [query, events, rides, meals, cosplays, users, myNames, expenses, rooms, ahead, currentTrip, hotelTrip]);

  // Give focus back to what opened the search when it closes. The opener is read while rendering the opening:
  // by the time an effect runs, the search box has already taken the focus.
  const openerRef = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current) openerRef.current = document.activeElement as HTMLElement | null;
  wasOpen.current = open;
  useEffect(() => {
    if (!open) return;
    return () => openerRef.current?.focus?.();
  }, [open]);

  // The back gesture closes the search, not the app.
  useBackClose(open, handleClose);

  function go(to: string, state?: RouteActionState) {
    setQuery("");
    onClose();
    navigate(to, state ? { state } : undefined);
  }

  function handleClose() {
    setQuery("");
    onClose();
  }

  if (!open) return null;

  const hasQuery = query.trim().length > 0;
  const hasResults = groups.length > 0;

  // In a portal: the header is a stacking context of its own, which would keep this under the tab bar.
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Zoeken"
      onKeyDown={(e) => { if (e.key === "Escape") handleClose(); }}
      className="fixed inset-0 z-[450] flex flex-col bg-paper"
      style={{ paddingTop: "env(safe-area-inset-top,0px)" }}
    >
      <div className="flex shrink-0 items-center gap-2 border-b-1.5 border-line px-4 py-3">
        <Search size={16} className="shrink-0 text-ink-3" />
        <input
          ref={inputRef}
          autoFocus
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Zoek in de app…"
          className="h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
        />
        <button
          type="button"
          onClick={handleClose}
          aria-label="Zoeken sluiten"
          className="icon-btn"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4">
        {!hasQuery && (
          <div className="space-y-3 pt-8 text-center">
            <p className="text-sm text-ink-3">Zoek een evenement, kamer, rit, activiteit, uitgave of lid, of probeer:</p>
            <div className="flex flex-wrap justify-center gap-2">
              {EXAMPLES.map((example) => (
                <button key={example} type="button" onClick={() => { setQuery(example); inputRef.current?.focus(); }} className="chip chip-off">
                  {example}
                </button>
              ))}
            </div>
          </div>
        )}
        {hasQuery && !hasResults && (
          <EmptyState compact icon={<Search size={22} />} title={`Niks gevonden voor “${query.trim()}”`} description="Controleer de spelling of zoek op iets anders." />
        )}
        <div className="space-y-5">
          {groups.map((group) => (
            <div key={group.label}>
              <p className="section-label mb-1.5 flex items-center gap-1.5">
                <group.icon size={12} />
                {group.label}
              </p>
              <div className="card-surface divide-y divide-line overflow-hidden">
                {group.rows.map((row) => (
                  <button
                    key={row.key}
                    type="button"
                    onClick={() => go(row.to, row.state)}
                    className="flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-sunken"
                  >
                    {group.label === "Crew" ? (
                      <UserAvatar name={row.title} className="h-8 w-8 shrink-0 text-[12px]" />
                    ) : (
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sunken text-ink-2">
                        {row.icon ? <row.icon size={14} /> : <group.icon size={14} />}
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-semibold text-ink">{row.title}</span>
                      {row.subtitle && <span className="block truncate text-xs text-ink-3">{row.subtitle}</span>}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  );
}
