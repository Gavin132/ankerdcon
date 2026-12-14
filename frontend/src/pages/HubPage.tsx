import { motion } from "framer-motion";
import { MapPin, ChevronRight } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { routes } from "../config/routes";

import { useAuthStore } from "../store/auth.store";
import { UserProfilePopup, type AnchorRect } from "../components/common/UserProfilePopup";
import { HubSkeleton } from "../components/common/Skeleton";
import { ForYouPanel } from "../components/hub/ForYouPanel";
import { useCalendar } from "../hooks/useCalendar";
import { useRides } from "../hooks/useRides";
import { useMeals } from "../hooks/useMeals";
import { useExpenses } from "../hooks/useExpenses";
import { useCurrentUser, useMyNames, useUsers } from "../hooks/useUsers";
import { groupCalendarEntries, dayShort } from "../utils/multiDay";
import { UpcomingEventsCarousel } from "../components/hub/UpcomingEventsCarousel";
import { QuickRideTiles } from "../components/hub/QuickRideTiles";
import { useIsViewer } from "../hooks/useIsViewer";
import { InstallHint, useShowInstallHint } from "../components/common/InstallHint";
import { MealTodayCard } from "../components/hub/MealTodayCard";
import { TicketShortcutCard } from "../components/hub/TicketShortcutCard";
import { LocationPingModal } from "../components/hub/LocationPingModal";
import { HubToday } from "../components/hub/HubToday";
import { useTodayPlan } from "../hooks/useTodayPlan";
import { StoryRing } from "../components/story/StoryRing";
import { StoryViewer } from "../components/story/StoryViewer";
import { AddStoryTile } from "../components/story/AddStoryTile";
import { useStorySummary } from "../hooks/useStories";
import { listItem, listContainer } from "../utils/motion";
import { parseEventDate, toDateKey, todayKey } from "../utils/date";
import { getNow, useTimeStore } from "../store/time.store";
import type { CalendarEvent, Meal, User } from "../types";

const MAX_CAROUSEL_ITEMS = 8;

const DAYS_NL = ["Zondag","Maandag","Dinsdag","Woensdag","Donderdag","Vrijdag","Zaterdag"];
const MONTHS_NL = ["jan","feb","mrt","apr","mei","jun","jul","aug","sep","okt","nov","dec"];

// ── Page ──────────────────────────────────────────────────────────────────────

export function HubPage() {
  const navigate = useNavigate();
  const viewer = useIsViewer();
  const installHint = useShowInstallHint();
  const currentUser = useAuthStore((s) => s.currentUser);
  const [popupUser, setPopupUser] = useState<User | null>(null);
  const [popupAnchorRect, setPopupAnchorRect] = useState<AnchorRect>({ top: 0, left: 0, right: 0, height: 0 });
  const [pingOpen, setPingOpen] = useState(false);
  const [storyViewerDayId, setStoryViewerDayId] = useState<string | null>(null);

  const { data: events, isLoading: evLoading } = useCalendar();
  const { data: rides } = useRides();
  const { data: meals } = useMeals();
  const { data: expenses = [] } = useExpenses();
  const { data: users } = useUsers();
  const { data: me } = useCurrentUser();
  const { myNames } = useMyNames();
  useTimeStore((s) => s.override); // re-render when the time-travel override changes
  const today = useTodayPlan();

  // `events` is available from useCalendar() regardless of its loading
  // state, so all of this (including the useStorySummary hook call) is safe
  // to compute before the evLoading early return below — it just yields
  // empty results on that first render instead of skipping a hook call,
  // which the Rules of Hooks don't allow.
  const todayStr = todayKey();
  const upcomingEntries = (events ?? [])
    .map((ev) => ({ ev, date: parseEventDate(ev.date) }))
    .filter((x): x is { ev: CalendarEvent; date: Date } => x.date !== null && toDateKey(x.date) >= todayStr)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const upcomingItems = groupCalendarEntries(upcomingEntries).slice(0, MAX_CAROUSEL_ITEMS);

  // Story rings — one per day of whichever trip is closest in date, past or
  // upcoming: the running one during an event, and in between two events the
  // one that's nearer (the one just gone stays until the next is closer). All
  // of its days are shown, including the ones already over.
  const storyDays: { id: string; label: string; dateKey: string }[] = (() => {
    const all = (events ?? [])
      .map((ev) => ({ ev, date: parseEventDate(ev.date) }))
      .filter((x): x is { ev: CalendarEvent; date: Date } => x.date !== null);
    const dayMs = 86_400_000;
    const todayMs = new Date(`${todayStr}T00:00:00`).getTime();
    // Days from today to the trip: 0 while it's on, else to its nearest edge.
    // On a tie the upcoming trip wins (its distance is nudged down by half a day).
    const distance = (days: { date: Date }[]) => {
      const first = Math.min(...days.map((d) => d.date.getTime()));
      const last = Math.max(...days.map((d) => d.date.getTime()));
      if (todayMs < first) return (first - todayMs) / dayMs - 0.5;
      if (todayMs > last) return (todayMs - last) / dayMs;
      return -1;
    };
    const closest = groupCalendarEntries(all)
      .map((item) => ({ item, d: distance(item.type === "single" ? [item] : item.events) }))
      .sort((a, b) => a.d - b.d)[0]?.item;
    if (!closest) return [];
    const dayEntries = closest.type === "single"
      ? [{ ev: closest.ev, date: closest.date as Date | null }]
      : closest.events;
    return dayEntries
      .filter((d): d is { ev: CalendarEvent; date: Date } => d.date !== null)
      .map(({ ev, date }) => ({ id: ev.id, label: `${dayShort(date)} ${date.getDate()}`, dateKey: toDateKey(date) }));
  })();
  const { data: storySummary } = useStorySummary(storyDays.map((d) => d.id));
  // Weeks before a trip the row is only empty circles, so it waits until a day has photos or the trip is a day away.
  const dayBefore = storyDays[0] ? toDateKey(new Date(new Date(`${storyDays[0].dateKey}T00:00:00`).getTime() - 86_400_000)) : null;
  const showStories = storyDays.length > 0 && (todayStr >= (dayBefore ?? todayStr) || storyDays.some((d) => (storySummary?.[d.id]?.photo_count ?? 0) > 0));
  // The quick "add to story" tile targets whichever trip day a photo added
  // right now would land in, by upload time: today's day, else the most recent
  // day that's over, else the trip's first day (same rule as tripUploadDay).
  const uploadTargetDay =
    storyDays.find((d) => d.dateKey === todayStr) ??
    [...storyDays].reverse().find((d) => d.dateKey < todayStr) ??
    storyDays[0] ??
    null;

  if (evLoading) return <HubSkeleton />;

  const now = getNow();
  const hour = now.getHours();
  const greeting = hour < 12 ? "Goedemorgen" : hour < 18 ? "Goedemiddag" : "Goedenavond";
  const todayFormatted = `${DAYS_NL[now.getDay()]} ${now.getDate()} ${MONTHS_NL[now.getMonth()]}`;

  // Nearest upcoming event — drives the quick-ride tiles below.
  const event = upcomingItems[0]
    ? (upcomingItems[0].type === "single" ? upcomingItems[0].ev : upcomingItems[0].events[0].ev)
    : null;

  const goingTo = (ev: CalendarEvent) =>
    (events ?? [])
      .filter((e) => (ev.multi_day_id ? e.multi_day_id === ev.multi_day_id : e.id === ev.id))
      .some((e) => (e.participants ?? []).some((p) => myNames.includes(p)));

  // Nearest upcoming meal that needs transport organised, for the event's own
  // restaurant quick-ride tiles — only relevant when the event has no hotel
  // (hotel events get the hotel-shuttle tiles instead).
  const restaurantMeal: Meal | undefined = event && !event.is_hotel
    ? (meals ?? [])
        .filter((m) => m.linked_event_id === event.id && m.transport_needed)
        .map((m) => ({ m, d: new Date(m.time.replace(" ", "T")) }))
        .filter((x) => !isNaN(x.d.getTime()) && x.d > now)
        .sort((a, b) => a.d.getTime() - b.d.getTime())
        .map((x) => x.m)[0]
    : undefined;

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <>
    <motion.div
      className="space-y-5"
      variants={listContainer}
      initial="hidden"
      animate="show"
    >

      {/* ── Greeting ──────────────────────────────────────────────────────── */}
      {me?.show_greeting !== false ? (
        <motion.div variants={listItem} className="min-w-0">
          <p className="label-quiet">
            {greeting} · {todayFormatted}
          </p>
          <h1 className="mt-1 truncate font-display text-[28px] font-extrabold uppercase leading-[0.95] tracking-[0.005em] text-ink md:text-[34px]">
            {me?.name ?? "…"}
          </h1>
        </motion.div>
      ) : (
        // The top bar names the page with a <p> here, so the page still needs its one heading.
        <h1 className="sr-only">Hub</h1>
      )}

      {/* ── Story rings ───────────────────────────────────────────────────── */}
      {showStories && (
        <motion.div variants={listItem}>
          <div className="-mx-4 flex gap-3 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {!viewer && (
              <>
                <AddStoryTile eventDayId={uploadTargetDay?.id ?? null} />
                <div className="w-px h-16 shrink-0 self-start bg-line" />
              </>
            )}
            {storyDays.map((day) => {
              const summary = storySummary?.[day.id];
              return (
                <StoryRing
                  key={day.id}
                  label={day.label}
                  hasPhotos={!!summary && summary.photo_count > 0}
                  hasUnseen={!!summary?.has_unseen}
                  previewUrl={summary?.preview_url}
                  onClick={() =>
                    summary && summary.photo_count > 0
                      ? setStoryViewerDayId(day.id)
                      : navigate(routes.event.view(day.id))
                  }
                />
              );
            })}
          </div>
        </motion.div>
      )}

      {/* ── Put the app on the home screen (phones, not when installed, not for 30 days after "Sluiten") ── */}
      {installHint.visible && installHint.kind && (
        <motion.div variants={listItem}>
          <InstallHint kind={installHint.kind} onDismiss={installHint.dismiss} />
        </motion.div>
      )}

      {/* Two columns on wide screens: the trip on the left, what needs doing on the right. On a phone the two
          columns dissolve (max-xl:contents): today's plan, the trip, "Voor jou", the two ride buttons, a meal today, the
          shortcuts. */}
      <div className="flex flex-col gap-5 xl:grid xl:grid-cols-[minmax(0,8fr)_minmax(0,4fr)] xl:items-start xl:gap-8">
        <div className="min-w-0 space-y-5 max-xl:contents max-xl:space-y-0">
          {/* ── On the day itself: under the stories, as wide as the trip card below ── */}
          {today && (
            <motion.div variants={listItem}>
              <HubToday trip={today.trip} plan={today.plan} />
            </motion.div>
          )}

          {/* ── Upcoming events carousel ───────────────────────────────── */}
          {upcomingItems.length > 0 && (
            <motion.div variants={listItem} className="max-xl:order-1">
              <UpcomingEventsCarousel
                items={upcomingItems}
                allEvents={events ?? []}
                meals={meals ?? []}
                users={users ?? []}
                onNavigate={(id) => navigate(routes.event.view(id))}
                onParticipantClick={(user, rect) => {
                  setPopupAnchorRect(rect);
                  setPopupUser(user);
                }}
              />
            </motion.div>
          )}

          {/* ── Quick ride shortcuts, straight under the trip — switches to the shared restaurant ride
                itself in the evening when a meal still needs transport. ── */}
          {/* Offering or taking a ride is for who is going; signing up comes first (the card above and "Voor jou"). */}
          {event && !viewer && goingTo(event) && (
            <motion.div variants={listItem} className="max-xl:order-3">
              <QuickRideTiles event={event} restaurantMeal={restaurantMeal} rides={rides ?? []} />
            </motion.div>
          )}

          {/* ── A mealplan today: shortcut to it ── */}
          <MealTodayCard
            className="max-xl:order-4"
            skipMine={!!today}
            meals={meals ?? []}
            myNames={[me?.name, ...(me?.aliases ?? [])].filter((n): n is string => !!n)}
          />
        </div>

        <div className="min-w-0 space-y-5 max-xl:contents max-xl:space-y-0">
          {/* ── Voor jou ─────────────────────────────────────────────────── */}
          <ForYouPanel
            className="max-xl:order-2"
            events={events ?? []}
            rides={rides ?? []}
            meals={meals ?? []}
            expenses={expenses}
            myName={me?.name}
          />

          {/* ── Shortcuts: one card with a row each, not a card per shortcut. On the day itself "Vandaag" at
                the top has both, so they are not listed twice. ── */}
          {!today && (
            <motion.div variants={listItem} className="card-surface divide-y divide-line overflow-hidden max-xl:order-5">
              <TicketShortcutCard events={events ?? []} />
              <button
                type="button"
                onClick={() => setPingOpen(true)}
                className="flex min-h-11 w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-sunken"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sunken text-ink">
                  <MapPin size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">Locatie pingen</span>
                  <span className="block text-xs text-ink-3">Laat de groep weten waar je bent</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-ink-3" />
              </button>
            </motion.div>
          )}
        </div>
      </div>

    </motion.div>

    <UserProfilePopup
      user={popupUser}
      open={popupUser !== null}
      isOwn={currentUser === popupUser?.id}
      anchorRect={popupAnchorRect}
      onClose={() => setPopupUser(null)}
      calendarEvents={events ?? []}
    />

    <LocationPingModal
      open={pingOpen}
      onClose={() => setPingOpen(false)}
      userNames={(users ?? []).map((u) => u.name)}
    />

    <StoryViewer
      eventDayId={storyViewerDayId ?? ""}
      open={storyViewerDayId !== null}
      onClose={() => setStoryViewerDayId(null)}
    />
    </>
  );
}

