import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Car, ChevronDown, History } from "lucide-react";
import { useLocation } from "react-router-dom";
import { Button } from "../../components/common/Button";
import { TripSheet } from "../../components/trip/TripSheet";
import { DayChips } from "../../components/trip/DayChips";
import { BringCarFields, useBringCar } from "../../components/transport/BringCar";
import { Segmented } from "../../components/common/Segmented";
import { RideRow } from "../../components/transport/RideRow";
import { RestaurantMealPrompt, RestaurantRideGroup } from "../../components/transport/RestaurantRideGroup";
import { useRides, useSetTransportAnswer, useTransportAnswers } from "../../hooks/useRides";
import { MyWay } from "../../components/transport/MyWay";
import { useRideForm } from "../../components/transport/useRideForm";
import { useUsers, useCurrentUser, useMyNames } from "../../hooks/useUsers";
import { useMeals } from "../../hooks/useMeals";
import { dayShort } from "../../utils/multiDay";
import { getRideStatus, isTimeOpen } from "../../utils/rides";
import { planDirection } from "../../utils/carBalance";
import { useTimeStore } from "../../store/time.store";
import { goesHomeDaily, isTripOver, tripRides } from "../../utils/trips";
import { defaultTransportView, isTravelDay, needsAWay, rideHow } from "../../utils/transportView";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useTrip } from "./tripContext";
import type { Direction, Ride } from "../../types";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

const SECTION_LABEL: Record<Direction, string> = {
  Inbound: "Heen",
  Outbound: "Terug",
  Restaurant: "Activiteiten",
};

const departureTime = (r: Ride) => new Date(r.departure_time.replace(" ", "T")).getTime();

/**
 * Event › Vervoer, opened as a bottom sheet over Overzicht. One day at a time
 * (day chips on a multi-day trip), with Heen, Terug and Eten as three sections
 * under each other. It opens on the day, and scrolls to the section, that the Hub's
 * "Rit aanbieden" and "Meerijden" tiles would open on (see `defaultTransportView`)
 * and then stays where the member puts it. Your own ride is the blue row. Adding a ride slides
 * the sheet to its own form view instead of stacking a second overlay on top.
 */
export function TripTransportSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const viewer = useIsViewer();
  const { trip } = useTrip();
  const location = useLocation();
  useTimeStore((s) => s.override); // re-render when the time-travel override changes
  const [view, setView] = useState<"list" | "form">("list");
  // The way the "Rit aanbieden" button goes: Heen or Terug by the time of day, like the tiles on the Hub (see `defaultTransportView`).
  const [startDirection, setStartDirection] = useState<Direction>("Inbound");
  // The sheet stays mounted when closed, so without this it reopened on the
  // create form. Waits for the slide-out to finish so the content does not
  // swap while it is still on screen.
  useEffect(() => {
    if (open) return;
    const t = window.setTimeout(() => setView("list"), 400);
    return () => window.clearTimeout(t);
  }, [open]);
  // Heen, Terug and Eten sit under each other; this is how the sheet scrolls to one of
  // them when it opens on something other than Heen (see `defaultTransportView`).
  const sectionRefs = useRef<Partial<Record<Direction, HTMLElement | null>>>({});
  function scrollToSection(direction: Direction, delayMs: number) {
    if (direction === "Inbound") return;
    window.setTimeout(() => sectionRefs.current[direction]?.scrollIntoView({ block: "start", behavior: "smooth" }), delayMs);
  }
  const [activeDayId, setActiveDayId] = useState(() => trip.days[0].ev.id);
  const [expandedRideId, setExpandedRideId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState<Direction[]>([]);
  const { data: allRides, isLoading } = useRides();
  const { data: users } = useUsers();
  const { data: currentUser } = useCurrentUser();
  const { isMine: isMyName } = useMyNames();
  const { data: meals = [] } = useMeals();
  const userNames = (users ?? []).map((u) => u.name);
  /** One form of a name, so someone on a ride under a former name isn't counted twice. */
  const canonicalName = (name: string) =>
    ((users ?? []).find((u) => u.name === name || u.discord_username === name || u.aliases?.includes(name))?.name ?? name).toLowerCase();

  // Each time the sheet opens, it picks the direction and day that are next up.
  useEffect(() => {
    if (!open) return;
    const myDayIds = trip.days.filter((d) => (d.ev.participants ?? []).some(isMyName)).map((d) => d.ev.id);
    const start = defaultTransportView(trip, meals, undefined, myDayIds);
    setActiveDayId(start.dayId);
    setStartDirection(start.direction);
    setExpandedRideId(null);
    setHistoryOpen([]);
    // Waits out the sheet's slide-in, so the scroll isn't swallowed by it.
    scrollToSection(start.direction, 450);
    // Deliberately only on open: later changes to the meals must not undo a choice.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const tripAllRides = tripRides(allRides ?? [], meals, trip);
  const { data: answers = [] } = useTransportAnswers(trip.id);
  const setAnswer = useSetTransportAnswer(trip.id, currentUser?.name ?? "");
  const tripMealIds = new Set(meals.filter((m) => m.linked_event_id && trip.eventIds.includes(m.linked_event_id)).map((m) => m.id));
  const tripMealOptions = meals.filter((m) => tripMealIds.has(m.id));

  // The dot on a day: you have not said how you get there, or somebody asks for a lift.
  const dayNeedsAttention = (id: string) =>
    (["Inbound", "Outbound"] as const).some((direction) => {
      const s = sectionOf(direction, id);
      return s.looking.length > 0 || (s.askMe && s.myAnswer !== "self");
    });

  // ── What the list shows: the three sections of one day ───────────────────
  const myCanon = currentUser ? canonicalName(currentUser.name) : null;
  const isMine = (r: Ride) =>
    !!myCanon && (canonicalName(r.driver) === myCanon || r.passengers.some((p) => canonicalName(p) === myCanon));
  const isActive = (r: Ride) => getRideStatus(r.departure_time).status !== "past";

  // Restaurant rides are created from the meal ("Ik rijd" on a meal that has no ride yet).
  const mealsWithoutRide = tripMealOptions.filter(
    (m) =>
      !isTripOver(trip) &&
      m.transport_needed &&
      m.linked_event_id === activeDayId &&
      !(allRides ?? []).some((r) => r.direction === "Restaurant" && r.linked_meal_id === m.id),
  );
  // No Eten without a meal on the trip (unless something already points there).
  const showEten = tripMealOptions.length > 0 || tripRides(allRides ?? [], meals, trip, activeDayId).some((r) => r.direction === "Restaurant");

  /** Everything one section (Heen, Terug or Eten) of a day shows. */
  function sectionOf(direction: Direction, dayId: string = activeDayId) {
    const all = tripRides(allRides ?? [], meals, trip, dayId).filter((r) => r.direction === direction);
    const active = all.filter(isActive).sort((a, b) => departureTime(a) - departureTime(b));
    const past = all.filter((r) => !isActive(r)).sort((a, b) => departureTime(a) - departureTime(b));
    // Someone can only be the driver of one ride per direction per day, so once
    // they have one, offering another would just invite a duplicate: the button
    // goes, and the ride itself offers to be taken back.
    const myDriverRide = direction !== "Restaurant" ? active.find((r) => isMyName(r.driver)) : undefined;
    const canOffer = direction !== "Restaurant" && !isTripOver(trip) && !myDriverRide && !viewer;
    const seated = new Set(all.flatMap((r) => [r.driver, ...r.passengers]).filter(Boolean).map(canonicalName));
    // With a hotel you travel there on the first day and back on the last; without one, both ways every day you are in.
    const daily = goesHomeDaily(trip);
    const dayIndex = trip.days.findIndex((d) => d.ev.id === dayId);
    const travelDay = direction !== "Restaurant" && !isTripOver(trip) && isTravelDay(trip, dayIndex, direction);
    const going = new Set((daily ? trip.days[dayIndex]?.ev.participants ?? [] : trip.participants).map(canonicalName));
    // In a car that way: that day, or with a hotel on any day (somebody who goes home early is not looking on the last).
    const covered = daily
      ? seated
      : new Set(tripAllRides.filter((r) => r.direction === direction).flatMap((r) => [r.driver, ...r.passengers]).filter(Boolean).map(canonicalName));
    const askMe = !viewer && direction !== "Restaurant" && needsAWay(trip, dayId, direction, tripAllRides, isMyName);
    const myAnswer = answers.find((a) => a.direction === direction && canonicalName(a.user_name) === myCanon)?.answer ?? null;
    // Who asked for a lift and has no seat yet: the ones to name. Who said nothing still counts for the goal of each car (below).
    const looking = !travelDay
      ? []
      : answers
          .filter((x) => x.direction === direction && x.answer === "lift")
          .map((x) => x.user_name)
          .filter((n) => going.has(canonicalName(n)) && !covered.has(canonicalName(n)));
    // How full each car should leave so nobody is left behind: everyone there that day, less who arranges it themselves.
    const arranged = new Set(answers.filter((x) => x.direction === direction && x.answer === "self").map((x) => canonicalName(x.user_name)));
    const there = (trip.days[dayIndex]?.ev.participants ?? [])
      .filter((n) => !arranged.has(canonicalName(n)) || seated.has(canonicalName(n)));
    const plan = direction !== "Restaurant" && !isTripOver(trip) ? planDirection(all, there, canonicalName) : null;
    return { all, active, past, canOffer, plan, looking, askMe, myAnswer, daily };
  }

  function pickDay(id: string) {
    setActiveDayId(id);
    setExpandedRideId(null);
    setHistoryOpen([]);
  }

  const [way, setWay] = useState<"quick" | "single">("quick");
  const bringCar = useBringCar(trip, currentUser?.name ?? "", () => {
    setView("list");
    scrollToSection(bringCar.leg ?? "Inbound", 250);
  });
  const form = useRideForm(trip, (direction, dayId) => {
    // Back on the list, looking at the ride that was just added.
    if (dayId) setActiveDayId(dayId);
    setExpandedRideId(null);
    setView("list");
    scrollToSection(direction, 250);
  });

  /** `leg`: asked for that way only ("Ik rijd" under Heen or Terug), so the other way is not offered along with it. */
  function openCreate(direction: Direction = "Inbound", dayId: string = activeDayId, leg: "Inbound" | "Outbound" | null = null) {
    form.open(direction, dayId);
    // Somebody who drives nothing (that way) on this trip yet starts on the quick way: just the seats.
    setWay("quick");
    bringCar.start(leg);
    setView("form");
  }

  useEffect(() => {
    // Opening the sheet straight from elsewhere (e.g. the Hub's restaurant
    // rides prompt) can ask a specific direction's form to pop right open.
    if (!open) return;
    const state = location.state as { tab?: Direction } | null;
    if (state?.tab) {
      openCreate(state.tab, defaultTransportView(trip, meals).dayId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  function renderRow(ride: Ride, plan: ReturnType<typeof sectionOf>["plan"], readOnly = false) {
    return (
      <RideRow
        key={ride.id}
        ride={ride}
        userNames={userNames}
        plan={readOnly ? null : plan}
        mine={isMine(ride)}
        expanded={expandedRideId === ride.id}
        onToggle={() => setExpandedRideId((prev) => (prev === ride.id ? null : ride.id))}
        canDelete={!readOnly && !isTripOver(trip)}
      />
    );
  }

  // A con day after the first of a hotel trip: everyone has to get from the hotel to the event again.
  const activeIndex = trip.days.findIndex((d) => d.ev.id === activeDayId);
  const shuttleDay = trip.isHotel && activeIndex > 0 && trip.days[activeIndex].ev.has_con !== false;

  function renderSection(direction: Direction) {
    const { active, past, plan, looking, askMe, myAnswer, daily, canOffer } = sectionOf(direction);
    const isEten = direction === "Restaurant";
    const others = looking.filter((n) => !isMyName(n));
    const count = active.length + (isTripOver(trip) ? past.length : isEten ? mealsWithoutRide.length : 0);
    // Once the trip is over everything has left: the rides are the list then, not something folded away under it.
    const over = isTripOver(trip);
    const historyShown = over || historyOpen.includes(direction);
    return (
      <section key={direction} ref={(el) => { sectionRefs.current[direction] = el; }} className="scroll-mt-2 space-y-2.5">
        <h3 className="flex items-baseline justify-between gap-2.5 text-[12.5px] font-semibold text-ink-3">
          {SECTION_LABEL[direction]}
          {count > 0 && (
            <span className="font-normal">
              {count} {isEten ? (count === 1 ? "activiteit" : "activiteiten") : count === 1 ? "rit" : "ritten"}
            </span>
          )}
        </h3>

        {askMe && (
          <MyWay
            direction={direction as "Inbound" | "Outbound"}
            answer={myAnswer}
            everyDay={daily && trip.days.length > 1}
            onDrive={canOffer ? () => openCreate(direction, activeDayId, direction as "Inbound" | "Outbound") : undefined}
            onAnswer={(answer) => setAnswer.mutate(
              { direction: direction as "Inbound" | "Outbound", answer },
              { onError: (e) => toast("error", errorText(e, "Kon je antwoord niet opslaan. Probeer opnieuw.")) },
            )}
          />
        )}

        {/* Not yourself: the button you chose already says so. */}
        {others.length > 0 && (
          <p className="text-[12.5px] leading-snug text-ink-2">
            <span className="font-semibold text-ink">{others.length === 1 ? "Zoekt een lift:" : "Zoeken een lift:"}</span> {others.join(", ")}
          </p>
        )}

        {isEten ? (
          active.length === 0 && mealsWithoutRide.length === 0 ? (
            over ? (past.length === 0 && <p className="py-1 text-xs text-ink-3">Geen activiteit met vervoer op deze dag.</p>)
              : <p className="py-1 text-xs text-ink-3">{past.length > 0 ? "Alle ritten zijn al vertrokken." : "Nog geen activiteit met vervoer op deze dag."}</p>
          ) : (
            <motion.div className="space-y-2.5" variants={container} initial="hidden" animate="show">
              {mealsWithoutRide.map((m) => <RestaurantMealPrompt key={m.id} meal={m} />)}
              {active.map((ride) => <RestaurantRideGroup key={ride.id} ride={ride} userNames={userNames} />)}
            </motion.div>
          )
        ) : active.length === 0 ? (
          others.length > 0 || (over && past.length > 0) ? null : (
            <p className="py-1 text-xs text-ink-3">
              {over ? "Geen ritten op deze dag."
                : past.length > 0 ? "Alle ritten zijn al vertrokken."
                : shuttleDay && direction === "Inbound"
                ? "Nog geen rit van het hotel. Spreek een vertrektijd af met je chauffeur en laat die hier zetten."
                : !isTravelDay(trip, activeIndex, direction as "Inbound" | "Outbound") ? (direction === "Inbound" ? "Niemand reist op deze dag heen." : "Niemand reist op deze dag terug.")
                : "Nog geen rit."}
            </p>
          )
        ) : (
          <div className="space-y-2.5">{active.map((ride) => renderRow(ride, plan))}</div>
        )}

        {past.length > 0 && (
          <div>
            {!over && <button
              type="button"
              onClick={() => setHistoryOpen((v) => (v.includes(direction) ? v.filter((d) => d !== direction) : [...v, direction]))}
              aria-expanded={historyShown}
              className="flex min-h-[40px] items-center gap-2 text-[13px] font-semibold text-ink-2 hover:text-ink"
            >
              <History size={14} />
              Geschiedenis <span className="font-mono tabular-nums">({past.length})</span>
              <ChevronDown size={14} className={`transition-transform duration-200 ${historyShown ? "rotate-180" : ""}`} />
            </button>}
            <AnimatePresence initial={false}>
              {historyShown && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="overflow-hidden"
                >
                  {isEten ? (
                    <div className={`space-y-2.5 ${over ? "" : "mt-2 opacity-60"}`}>
                      {past.map((ride) => <RestaurantRideGroup key={ride.id} ride={ride} userNames={userNames} />)}
                    </div>
                  ) : (
                    <div className={`space-y-2.5 ${over ? "" : "mt-2"}`}>{past.map((ride) => renderRow(ride, plan, true))}</div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        )}
      </section>
    );
  }

  const iDrive = (d: Direction) => tripAllRides.some((r) => r.direction === d && isMyName(r.driver));
  const bringCarShown =
    !viewer && !isLoading && !isTripOver(trip) && !!currentUser &&
    !(bringCar.leg ? iDrive(bringCar.leg) : iDrive("Inbound") || iDrive("Outbound"));
  const quick = view === "form" && bringCarShown && !form.restaurant && way === "quick";

  // One button for both ways; the form asks which one (Heen or Terug). Not while a section above asks "Hoe kom je er?":
  // "Ik rijd" there is the same thing.
  const sections = (["Inbound", "Outbound"] as const).map((direction) => ({ direction, ...sectionOf(direction) }));
  const offerDirections: Direction[] = sections.filter((s) => s.canOffer).map((s) => s.direction);
  const listFooter =
    offerDirections.length > 0 && !sections.some((s) => s.askMe) ? (
      <Button variant="soft" className="w-full" onClick={() => openCreate(offerDirections.includes(startDirection) ? startDirection : offerDirections[0], activeDayId)}>
        <Car size={16} /> Rit aanbieden
      </Button>
    ) : undefined;

  // On a trip of several days your way home is under another chip: both of your rides on top, whatever day is open.
  const myLegs = trip.days.length > 1 && !isTripOver(trip)
    ? (["Inbound", "Outbound"] as const).flatMap((direction) => {
        const mine = tripAllRides.filter((r) => r.direction === direction && isMine(r) && isActive(r)).sort((a, b) => departureTime(a) - departureTime(b))[0];
        return mine ? [mine] : [];
      })
    : [];
  const showMyLegs = myLegs.some((r) => r.linked_event_id !== activeDayId);
  function openMyLeg(ride: Ride) {
    if (ride.linked_event_id) pickDay(ride.linked_event_id);
    setExpandedRideId(ride.id);
    scrollToSection(ride.direction, 250);
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      viewKey={view}
      guard={view === "form"}
      onBack={view === "form" ? () => setView("list") : undefined}
      title={view === "form" ? form.title : "Vervoer"}
      subtitle={view === "form" ? (quick ? "Alleen het aantal plekken is nodig" : form.subtitle) : `${trip.title} · ${trip.dateRange}`}
      headerExtra={view === "list" && trip.days.length > 1 ? (
        <DayChips days={trip.days} value={activeDayId} onChange={(id) => id && pickDay(id)} attention={dayNeedsAttention} />
      ) : undefined}
      footer={view === "form" ? (quick ? (
        <Button className="w-full" loading={bringCar.pending} onClick={bringCar.register}>Auto aanbieden</Button>
      ) : form.footer) : listFooter}
    >
      {view === "form" ? (
        <div className="space-y-4">
          {/* Only while you drive nothing on this trip yet: two ways into the same "Rit aanbieden". */}
          {bringCarShown && !form.restaurant && (
            <Segmented
              fill
              label="Hoe wil je je rit aanbieden?"
              value={way}
              onChange={setWay}
              options={[{ value: "quick", label: "Snel" }, { value: "single", label: "Met tijd en plek" }]}
            />
          )}
          {quick ? <BringCarFields car={bringCar} canBoth={!iDrive(bringCar.leg === "Inbound" ? "Outbound" : "Inbound")} /> : form.body}
        </div>
      ) : (
        <div className="space-y-5">
          {showMyLegs && (
            <ul className="divide-y divide-line border-y border-line">
              {myLegs.map((ride) => (
                <li key={ride.id}>
                  <button type="button" onClick={() => openMyLeg(ride)} className="flex min-h-11 w-full items-center gap-3 text-left text-[13.5px] transition-colors hover:bg-sunken">
                    <span className="w-11 shrink-0 text-ink-3">{SECTION_LABEL[ride.direction]}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink">{rideHow(ride, isMyName)}</span>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {dayShort(new Date(departureTime(ride)))} {isTimeOpen(ride) ? "tijd volgt" : ride.departure_time.replace("T", " ").slice(11, 16)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeDayId}
              className="space-y-6"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: "easeOut" }}
            >
              {isLoading ? (
                <div className="space-y-2.5">
                  {[0, 1, 2].map((i) => <div key={i} className="h-[64px] animate-pulse rounded-xl bg-sunken" />)}
                </div>
              ) : (
                <>
                  {renderSection("Inbound")}
                  {renderSection("Outbound")}
                  {showEten && renderSection("Restaurant")}
                </>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      )}
    </TripSheet>
  );
}
