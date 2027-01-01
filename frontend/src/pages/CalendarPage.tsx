import { LoadFailed } from "../components/common/LoadFailed";
import { useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { CalendarDays, CalendarPlus, Copy, Check } from "lucide-react";
import { UpcomingList } from "../components/calendar/UpcomingList";
import { CollectedStubs } from "../components/calendar/CollectedStubs";
import { RecapView } from "../components/calendar/recap/RecapView";
import { TripRsvpModal } from "../components/calendar/TripRsvpModal";
import { EmptyState } from "../components/common/EmptyState";
import { Segmented } from "../components/common/Segmented";
import { useUsers } from "../hooks/useUsers";
import { useMeals } from "../hooks/useMeals";
import { useRides } from "../hooks/useRides";
import { useCalendar, useCalendarFeedPath } from "../hooks/useCalendar";
import { useTripRsvp } from "../hooks/useTripRsvp";
import { useTimeStore } from "../store/time.store";
import { toDateKey, todayKey } from "../utils/date";
import { buildTrips } from "../utils/trips";
import { env } from "../config/env";

/**
 * Agenda tab: upcoming trips as a list by month with past trips collected
 * as stubs underneath, or Recap — a month grid for looking back at past
 * trips (and ahead). Sign-up and the .ics feed live here too.
 */
export function CalendarPage() {
  useTimeStore((s) => s.override); // re-render when the time-travel override changes
  const [calendarView, setCalendarView] = useState<"list" | "recap">("list");
  const subscribeRef = useRef<HTMLDivElement>(null);
  const [subscribeOpen, setSubscribeOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manageTripId, setManageTripId] = useState<string | null>(null);

  const { data: users = [] } = useUsers();
  const { data: calendarEvents = [], isLoading, isError, refetch } = useCalendar();
  const { data: meals = [] } = useMeals();
  const { data: rides = [] } = useRides();
  const tripRsvp = useTripRsvp();
  const { myNames, manageRsvp } = tripRsvp;

  const trips = useMemo(() => buildTrips(calendarEvents), [calendarEvents]);
  const today = todayKey();
  const upcomingTrips = trips.filter((t) => toDateKey(t.days[t.days.length - 1].date) >= today);
  const pastTrips = trips.filter((t) => toDateKey(t.days[t.days.length - 1].date) < today).reverse();
  const manageTrip = trips.find((t) => t.id === manageTripId) ?? null;

  const { data: feedPath } = useCalendarFeedPath(subscribeOpen);
  const feedUrl = feedPath ? `${env.API_BASE_URL || window.location.origin}${feedPath}` : "";
  const googleCalUrl = `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(feedUrl.replace(/^https?:/, "webcal:"))}`;

  function copyFeedUrl() {
    if (!feedUrl) return;
    navigator.clipboard.writeText(feedUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  if (isError && calendarEvents.length === 0) return <LoadFailed onRetry={() => void refetch()} />;

  if (isLoading) {
    return (
      <div className="animate-pulse space-y-3">
        <div className="h-10 rounded-xl bg-sunken" />
        <div className="h-72 rounded-2xl bg-sunken" />
        <div className="h-24 rounded-2xl bg-sunken" />
      </div>
    );
  }

  if (calendarEvents.length === 0) {
    return (
      <EmptyState
        icon={<CalendarDays size={36} />}
        title="Nog geen evenementen"
        description="Zodra er een evenement gepland is, verschijnt het hier."
      />
    );
  }

  return (
    <div className="space-y-5">
      <Segmented
        fill
        label="Weergave"
        options={[{ value: "list", label: "Komend" }, { value: "recap", label: "Kalender" }]}
        value={calendarView}
        onChange={setCalendarView}
      />

      {/* Content first; the agenda link at the bottom, as it is set up once and then never needed again. */}
      <AnimatePresence mode="wait">
        {calendarView === "list" ? (
          <motion.div key="list" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="space-y-6">
            {upcomingTrips.length > 0 ? (
              <UpcomingList
                trips={upcomingTrips}
                users={users}
                myNames={myNames}
                onJoin={tripRsvp.joinTrip}
                onToggleDay={(trip, day) => tripRsvp.toggleDay(trip, day)}
              />
            ) : (
              <div className="card-surface">
                <EmptyState
                  compact
                  icon={<CalendarDays size={28} />}
                  title="Niks gepland"
                  description="Er staat nog geen nieuw evenement in de agenda. Hieronder vind je alles waar jullie al geweest zijn."
                />
              </div>
            )}
            <CollectedStubs trips={pastTrips} myNames={myNames} />
          </motion.div>
        ) : (
          <motion.div key="recap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}>
            <RecapView
              trips={trips}
              myNames={myNames}
              users={users}
              rides={rides}
              meals={meals}
              onJoin={tripRsvp.joinTrip}
              onLeave={tripRsvp.leaveTrip}
              onManage={(trip) => setManageTripId(trip.id)}
            />
          </motion.div>
        )}
      </AnimatePresence>

      <div>
        <button
          type="button"
          onClick={() => setSubscribeOpen((v) => !v)}
          aria-expanded={subscribeOpen}
          className="btn-soft w-full px-3"
        >
          <CalendarPlus size={16} />
          In je telefoonagenda
        </button>
      </div>

      <AnimatePresence>
        {subscribeOpen && (
          <motion.div
            ref={subscribeRef}
            // It opens under the last thing on the page, so below the screen.
            onAnimationComplete={(to) => (to as { opacity?: number }).opacity === 1 && subscribeRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            className="scroll-mb-28 overflow-hidden"
          >
            <div className="card-surface space-y-3 p-4">
              <p className="text-sm text-ink-2">
                Kopieer de link en voeg hem in de agenda-app van je telefoon toe als agenda via een URL (of abonnement). Nieuwe
                evenementen komen er dan vanzelf in.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={copyFeedUrl} disabled={!feedUrl} className="btn-soft px-3">
                  {copied ? <Check size={16} className="text-ok" /> : <Copy size={16} />}
                  {copied ? "Gekopieerd" : feedUrl ? "Link kopiëren" : "Link ophalen…"}
                </button>
                <a
                  href={feedUrl ? googleCalUrl : undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={!feedUrl}
                  className="btn-soft px-3"
                >
                  Openen in Google Agenda
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <TripRsvpModal
        trip={manageTrip}
        users={users}
        onClose={() => setManageTripId(null)}
        onConfirm={(mode, names, dayIds) => { if (manageTrip) void manageRsvp(manageTrip, mode, names, dayIds); }}
      />
    </div>
  );
}
