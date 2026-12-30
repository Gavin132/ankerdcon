import { Fragment, useEffect, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCalendar, useHotelRooms } from "../../hooks/useCalendar";
import { useCurrentUser, useUsers } from "../../hooks/useUsers";
import { useMeals } from "../../hooks/useMeals";
import { useRides, useTransportAnswers } from "../../hooks/useRides";
import { useCosplays } from "../../hooks/useCosplays";
import { useExpenses } from "../../hooks/useExpenses";
import { useStorySummary } from "../../hooks/useStories";
import { useTicketMarks, useTicketPoll } from "../../hooks/useTicketPoll";
import { useTripRsvp } from "../../hooks/useTripRsvp";
import { useRouteAction } from "../../hooks/useRouteAction";
import { useTimeStore } from "../../store/time.store";
import { toast } from "../../store/toast.store";
import { routes } from "../../config/routes";
import { TripTicket } from "../../components/trip/TripTicket";
import { TripHeaderBar } from "../../components/trip/TripHeaderBar";
import { TripProgram } from "../../components/trip/TripProgram";
import { tripProgram } from "../../utils/tripProgram";
import { TripTile } from "../../components/trip/TripTile";
import { OpenPointsSheet } from "../../components/trip/OpenPointsSheet";
import { openPoints } from "../../utils/openPoints";
import { ListChecks } from "lucide-react";
import { TripTodos } from "../../components/trip/TripTodos";
import { photoDays } from "../../utils/tripPhotos";
import { tripTodos } from "../../utils/tripTodos";
import { TodayBlock } from "../../components/trip/TodayBlock";
import { useParkingSpots } from "../../hooks/useParking";
import { useEventCardStore } from "../../store/eventCard.store";
import { useIsWideScreen } from "../../hooks/useIsWideScreen";
import { AnimatedHeight } from "../../components/common/AnimatedHeight";
import { todayPlan } from "../../utils/today";
import { HeaderAction } from "../../components/layout/HeaderAction";
import { ShareButton } from "../../components/common/ShareButton";
import { TripManageLink } from "../../components/trip/TripManageLink";
import { TripSwitcher, TripSwitcherButton } from "../../components/trip/TripSwitcher";
import { SwipeHint } from "../../components/trip/SwipeHint";
import { Carousel } from "../../components/common/Carousel";
import { TripRsvpModal } from "../../components/calendar/TripRsvpModal";
import { StoryViewer } from "../../components/story/StoryViewer";
import {
  CosplayTile, ExpensesTile, PhotosTile, PracticalSheet, PracticalTile, RoomsTile, TicketSheet, TicketTile, TransportTile, WeatherSheet, WeatherTile,
  hasPracticalInfo,
} from "../../components/trip/TripTiles";
import { buildTrips, tripInfo, tripOutliers, tripPhase, tripUploadDay, type Trip, type TripDay, type TripPhase } from "../../utils/trips";
import { useTrip } from "./tripContext";
import { TripPhotosSheet } from "../../components/trip/TripPhotosSheet";
import { TripTransportSheet } from "./TripTransportTab";
import { TripCosplaySheet } from "./TripCosplayTab";
import { TripRoomsSheet } from "./TripRoomsTab";

type TileId = "transport" | "rooms" | "cosplay" | "weather" | "photos" | "practical" | "expenses" | "tickets";

/** The same order before and during the event, so nothing moves; afterwards what is left to look at or to pay comes first. */
const TILE_ORDER: Record<TripPhase, TileId[]> = {
  upcoming: ["transport", "rooms", "practical", "tickets", "weather", "cosplay", "expenses", "photos"],
  live: ["transport", "rooms", "practical", "tickets", "weather", "cosplay", "expenses", "photos"],
  past: ["photos", "expenses", "transport", "rooms", "cosplay"],
};

/**
 * One trip's Overzicht: its ticket and a row per part of the trip. `active` is the trip the URL is on: the others are the
 * slides beside it in the carousel, there to be swiped to, so only the active one owns the sheets that open over the page.
 */
function TripOverviewPanel({ trip, active }: { trip: Trip; active: boolean }) {
  useTimeStore((s) => s.override); // re-render when the time-travel override changes
  const { data: users = [] } = useUsers();
  const { data: meals = [] } = useMeals();
  const { data: rides = [] } = useRides();
  const { data: cosplays = [] } = useCosplays();
  const { data: expenses = [] } = useExpenses();
  const { data: storySummary } = useStorySummary(trip.eventIds);
  const hotelDay = trip.days.find((d) => d.ev.is_hotel)?.ev;
  const { data: rooms = [] } = useHotelRooms(hotelDay?.id ?? "", { enabled: !!hotelDay });
  const { myNames, joinTrip, leaveTrip, toggleDay, manageRsvp } = useTripRsvp();
  const { data: ticketPoll } = useTicketPoll(trip.id);
  const { data: answers = [] } = useTransportAnswers(trip.id);

  const [justJoined, setJustJoined] = useState(false);
  const { data: me } = useCurrentUser();
  const { data: marks = [] } = useTicketMarks(trip.id, active && !!me?.is_admin);
  const [openPointsOpen, setOpenPointsOpen] = useState(false);
  const [manageOpen, setManageOpen] = useState(false);
  const [weatherOpen, setWeatherOpen] = useState(false);
  const [practicalOpen, setPracticalOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState<false | "all" | "mine">(false);
  // On a phone the card starts folded once you are signed up (a setting); what you do with the arrow or the sign-up wins over that.
  const wide = useIsWideScreen();
  const autoCollapse = useEventCardStore((s) => s.autoCollapse);
  const [cardChoice, setCardChoice] = useState<boolean | null>(null);
  const going = trip.days.some((d) => d.ev.participants.some((p) => myNames.includes(p)));
  const cardOpen = cardChoice ?? !(autoCollapse && going && !wide);
  // ?openTicket=1 opens the ticket sheet once (the sheet itself isn't part of the
  // ?sheet= routing, since it's purely local/per-device — this is a one-shot flag,
  // not a real deep link anyone else could open). The Hub's shortcut no longer
  // uses it: that opens the sheet over the Hub; the mobile audit does.
  const [searchParams, setSearchParams] = useSearchParams();
  useEffect(() => {
    if (!active || !searchParams.get("openTicket")) return;
    // A trip that is over has no ticket to show at a gate.
    if (tripPhase(trip) === "past") return;
    setTicketOpen("all");
    const next = new URLSearchParams(searchParams);
    next.delete("openTicket");
    setSearchParams(next, { replace: true });
    // Runs once, right after mount — not on every searchParams change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // The global search lands here with the ticket or the info open.
  useRouteAction("openTicket", () => setTicketOpen("mine"), active);
  useRouteAction("openInfo", () => setPracticalOpen(true), active);
  const [viewing, setViewing] = useState<{ dayId: string; takenOn: string | null } | null>(null);

  const phase = tripPhase(trip);
  const info = tripInfo(trip);
  const uploadDay = tripUploadDay(trip);
  const { data: parkingSpots = [] } = useParkingSpots(phase === "live" ? trip.id : undefined);
  const today = phase === "live" ? todayPlan(trip, { rides, meals, rooms, spots: parkingSpots, myNames }) : undefined;

  async function onToggleDay(day: TripDay) {
    // Never fold the card away under the finger that is choosing days.
    setCardChoice(true);
    const joined = await toggleDay(trip, day);
    if (joined) setJustJoined(true);
  }

  const todos = active ? tripTodos(trip, { rides, meals, rooms, users, answers, poll: ticketPoll, myNames }) : [];
  // With nothing planned a column for the programme is mostly air: on a computer the parts then take the width, two beside each other.
  const sparse = !today && tripProgram(trip, { rides, meals, myNames, today }).length === 0;
  const openRows = active && me?.is_admin ? openPoints(trip, { users, rides, meals, rooms, answers, expenses, marks }) : null;
  const hasPhotos = photoDays(trip, storySummary).length > 0;

  const tiles: Record<TileId, ReactNode> = {
    transport: <TransportTile trip={trip} phase={phase} rides={rides} meals={meals} />,
    rooms: trip.isHotel && <RoomsTile trip={trip} phase={phase} rooms={rooms} users={users} myNames={myNames} />,
    cosplay: trip.hasCon && <CosplayTile trip={trip} cosplays={cosplays} myNames={myNames} />,
    // Far ahead it says what is usual that time of year, close by it is the forecast.
    weather: !!trip.location && <WeatherTile trip={trip} onOpen={() => setWeatherOpen(true)} />,
    // Before the event there is nothing to photograph yet.
    photos: (phase !== "upcoming" || hasPhotos) && (
      <PhotosTile trip={trip} phase={phase} summary={storySummary} onOpenDay={(dayId, takenOn = null) => setViewing({ dayId, takenOn })} uploadDayId={uploadDay?.ev.id} />
    ),
    practical: (hasPracticalInfo(info) || tripOutliers(trip, users).length > 0) && <PracticalTile info={info} trip={trip} onOpen={() => setPracticalOpen(true)} />,
    expenses: <ExpensesTile trip={trip} phase={phase} expenses={expenses} myNames={myNames} />,
    // A party at someone's house needs no ticket: the row is for a con, or when tickets were set up or voted on.
    tickets: (trip.hasCon || !!ticketPoll || !!info.ticket_url || (info.ticket_types?.length ?? 0) > 0) && (
      <TicketTile trip={trip} poll={ticketPoll} onOpen={() => setTicketOpen("all")} />
    ),
  };

  return (
    <>
      <div className="space-y-4">
        <AnimatedHeight>
          {/* The one that takes over fades in while the height glides to it; on first sight nothing moves. */}
          <motion.div key={cardOpen ? "card" : "bar"} initial={cardChoice === null ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}>
            {!cardOpen ? (
              <TripHeaderBar trip={trip} phase={phase} users={users} myNames={myNames} onExpand={() => setCardChoice(true)} />
            ) : (
              <TripTicket
                onCollapse={() => setCardChoice(false)}
                trip={trip}
                phase={phase}
                users={users}
                myNames={myNames}
                description={info.description}
                hotel={info.hotel_location}
                website={info.website ?? undefined}
                justJoined={justJoined}
                onToggleDay={onToggleDay}
                onJoin={() => {
                  setCardChoice(true);
                  setJustJoined(true);
                  joinTrip(trip);
                }}
                onLeave={() => {
                  setJustJoined(false);
                  leaveTrip(trip);
                }}
                onManage={() => setManageOpen(true)}
              />
            )}
          </motion.div>
        </AnimatedHeight>

        {/* First what is yours to do, then the event by the clock, then a row per part of it. From lg the rows sit beside it. */}
        <div className={`grid grid-cols-[minmax(0,1fr)] gap-5 lg:items-start ${sparse ? "" : "lg:grid-cols-2"}`}>
          <div className={`space-y-5 ${sparse && todos.length > 0 ? "lg:grid lg:grid-cols-2 lg:items-start lg:gap-5 lg:space-y-0" : ""} ${phase === "past" ? "max-lg:order-last" : ""}`}>
            <TripTodos tripId={trip.id} todos={todos} onTicket={() => setTicketOpen("all")} />
            {today && <TodayBlock trip={trip} plan={today} myNames={myNames} onShowTicket={() => setTicketOpen("mine")} />}
            <TripProgram trip={trip} active={active} phase={phase} rides={rides} meals={meals} myNames={myNames} today={today} />
          </div>
          <section aria-label="Over dit evenement" className={`card-surface divide-y divide-line overflow-hidden ${sparse ? "lg:grid lg:grid-cols-2 lg:gap-px lg:divide-y-0 lg:bg-line lg:[&>*:last-child:nth-child(odd)]:col-span-2 lg:[&>*]:bg-surface" : ""}`}>
            {openRows && (openRows.length > 0 || phase !== "past") && (
              <TripTile
                icon={ListChecks}
                label="Wie moet nog wat"
                summary={openRows.length === 0 ? "Iedereen is klaar" : `${openRows.length} ${openRows.length === 1 ? "persoon" : "mensen"} · alleen admins zien dit`}
                onOpen={() => setOpenPointsOpen(true)}
              />
            )}
            {TILE_ORDER[phase].map((id) => tiles[id] && <Fragment key={id}>{tiles[id]}</Fragment>)}
          </section>
        </div>
      </div>

      <TripRsvpModal
        trip={active && manageOpen ? trip : null}
        users={users}
        onClose={() => setManageOpen(false)}
        onConfirm={(mode, names, dayIds) => void manageRsvp(trip, mode, names, dayIds)}
      />

      {active && (
        <>
          {trip.location && <WeatherSheet open={weatherOpen} onClose={() => setWeatherOpen(false)} trip={trip} />}
          <PracticalSheet open={practicalOpen} onClose={() => setPracticalOpen(false)} info={info} trip={trip} />
          <TicketSheet open={!!ticketOpen} mineOnly={ticketOpen === "mine"} onClose={() => setTicketOpen(false)} trip={trip} poll={ticketPoll} />
          {openRows && <OpenPointsSheet open={openPointsOpen} onClose={() => setOpenPointsOpen(false)} trip={trip} rows={openRows} />}
          <StoryViewer eventDayId={viewing?.dayId ?? ""} takenOn={viewing?.takenOn} open={viewing !== null} onClose={() => setViewing(null)} />
        </>
      )}
    </>
  );
}

/**
 * Event › Overzicht: the trips as a row you swipe through, each with its ticket and a row per part of the trip
 * (`TripOverviewPanel`). Swiping to the next trip moves the URL to it, and the URL moving (the switcher) glides the row there:
 * the same `Carousel` as the Hub and the Agenda, so paging through events moves the same way everywhere. Rows summarise
 * and link to their own page, where things get changed; only read-only info (weather, practical) unfolds in place.
 */
export function TripOverviewTab() {
  const { trip, activeTab, dayId } = useTrip();
  const navigate = useNavigate();
  const { myNames } = useTripRsvp();
  const [switcherOpen, setSwitcherOpen] = useState(false);

  // The trips, chronological like the switcher's list: the carousel pages through them.
  const { data: calendar = [] } = useCalendar();
  const allTrips = buildTrips(calendar);
  const at = allTrips.findIndex((t) => t.id === trip.id);
  // Bumped on every trip switch (swipe or otherwise) — the swipe hint below
  // watches this to cut itself short the moment its lesson is no longer needed.
  const [tripSwitchCount, setTripSwitchCount] = useState(0);
  const goToTrip = (index: number) => {
    const target = allTrips[index];
    if (!target) return;
    setTripSwitchCount((c) => c + 1);
    navigate(routes.trip.view(target.id));
    window.scrollTo(0, 0);
  };

  /** Closes whichever sheet the URL currently has open, back to plain Overzicht. */
  const closeSheet = () => navigate(routes.trip.view(trip.id, "overview", dayId ?? undefined), { replace: true });

  async function onShare() {
    const url = `${window.location.origin}${routes.trip.view(trip.id)}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: trip.title, url });
      } catch {
        // user cancelled the share sheet — not an error
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("success", "Link gekopieerd!");
    } catch {
      toast("error", "Kon de link niet kopiëren.");
    }
  }

  return (
    <div className="space-y-4">
      <SwipeHint enabled={at >= 0 && activeTab === "overview" && allTrips.length > 1} dismissedBy={tripSwitchCount} />
      {/* No switcher icon up here: it was the Agenda tab's calendar icon, and swiping and "Andere evenementen" below
          already switch. */}
      <HeaderAction>
        <TripManageLink trip={trip} />
        <ShareButton onClick={onShare} />
      </HeaderAction>

      {at >= 0 ? (
        <Carousel
          items={allTrips}
          itemKey={(t) => t.id}
          index={at}
          onIndexChange={goToTrip}
          gap="gap-4"
          // Only the trips at and beside the one in view are drawn; the rest are empty slides, so a long list of trips
          // does not load every trip's rides, rooms and photos at once. "In view" counts both the URL and where the row
          // is scrolled to: the URL lags a swipe, and a second swipe would otherwise land on an empty, short slide.
          renderItem={(t, i, _, fromView) => (Math.abs(i - at) <= 1 || fromView <= 1 ? <TripOverviewPanel trip={t} active={t.id === trip.id} /> : <div aria-hidden className="h-24" />)}
        />
      ) : (
        <TripOverviewPanel trip={trip} active />
      )}

      <TripSwitcherButton onClick={() => setSwitcherOpen(true)} />
      <TripSwitcher open={switcherOpen} onClose={() => setSwitcherOpen(false)} currentId={trip.id} myNames={myNames} />

      {/* Every other part of the trip opens as a sheet over this page instead of its own route. */}
      <TripTransportSheet open={activeTab === "transport"} onClose={closeSheet} />
      <TripPhotosSheet trip={trip} open={activeTab === "photos"} onClose={closeSheet} />
      {trip.hasCon && <TripCosplaySheet open={activeTab === "cosplay"} onClose={closeSheet} />}
      {trip.isHotel && <TripRoomsSheet open={activeTab === "rooms"} onClose={closeSheet} />}
    </div>
  );
}
