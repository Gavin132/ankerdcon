import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { CalendarDays, CheckCircle2, ChevronRight, Wallet } from "lucide-react";
import { routes } from "../../config/routes";
import { EmptyState } from "../../components/common/EmptyState";
import { useAdminStats, useAdminUsers } from "../../hooks/useAdmin";
import { useAdminAnnouncements } from "../../hooks/useAnnouncements";
import { useAdminFeedback } from "../../hooks/useFeedback";
import { useIsDesktop } from "../../hooks/useIsWideScreen";
import { useCalendar } from "../../hooks/useCalendar";
import { useTripOpenPoints } from "../../hooks/useTripOpenPoints";
import { useExpenses } from "../../hooks/useExpenses";
import { useUsers } from "../../hooks/useUsers";
import type { RouteActionState } from "../../hooks/useRouteAction";
import { countOf, formatAmount } from "../../utils/format";
import { matchesFilter, unpaidAfter, type OpenPointsFilter } from "../../utils/openPoints";
import { buildTrips, isTripOver, tripPeople, tripWhen, type Trip } from "../../utils/trips";
import { AdminPage } from "./components/AdminPage";
import { AdminHead } from "./components/AdminHead";
import { ADMIN_SECTIONS } from "./constants";

const KINDS: { id: OpenPointsFilter; label: string }[] = [
  { id: "ride", label: "zonder rit" },
  { id: "ticket", label: "zonder ticket" },
  { id: "room", label: "zonder kamer" },
  { id: "payment", label: "met geld open" },
];

/** What is still open for an event, each with the place in Beheer that has the names. */
function useOpenLines(trip: Trip) {
  const { rows, isLoading, roomsMissing, notVoted } = useTripOpenPoints(trip);
  const people = KINDS.map((k) => ({
    ...k,
    count: rows.filter((r) => r.items.some((i) => matchesFilter(i, k.id))).length,
    to: routes.admin.trip.view(trip.id, "people", k.id),
  })).filter((k) => k.count > 0);
  const notes = [
    ...(notVoted > 0 ? [{ text: `${notVoted} nog niet gestemd in de ticket poll`, to: routes.admin.trip.view(trip.id, "tickets") }] : []),
    ...(roomsMissing ? [{ text: "nog geen kamers gemaakt", to: routes.trip.view(trip.id, "rooms") }] : []),
  ];
  return { people, notes, isLoading };
}

/** An event with what is open. On a phone only the first (under way, or the next one). Every number leads to the names behind it. */
function NextTrip({ trip, half }: { trip: Trip; /** Two cards beside each other: the numbers get two to a line. */ half?: boolean }) {
  const { data: users = [] } = useUsers();
  const { people, notes, isLoading } = useOpenLines(trip);
  return (
    <section className="card-surface overflow-hidden">
      <Link to={routes.admin.trip.view(trip.id)} className="flex items-center gap-3 p-4 transition-colors hover:bg-sunken">
        <span className="min-w-0 flex-1">
          <span className="block break-words font-display text-[26px] font-extrabold uppercase leading-none text-ink">{trip.title}</span>
          <span className="mt-1.5 block text-[13px] text-ink-2">{trip.dateRange} · {tripWhen(trip)} · {countOf(tripPeople(trip, users).length, "persoon", "mensen")}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-3" />
      </Link>
      {isLoading ? (
        <div className="m-4 mt-0 h-16 animate-pulse rounded-xl bg-sunken" />
      ) : people.length === 0 && notes.length === 0 ? (
        <p className="flex items-center gap-2 border-t-1.5 border-line px-4 py-3 text-sm text-ink-2"><CheckCircle2 size={16} className="shrink-0 text-ok" /> Alles is geregeld.</p>
      ) : (
        <>
          {people.length > 0 && (
            <div className={`grid grid-cols-2 gap-px border-t-1.5 border-line bg-line ${half ? "" : "sm:grid-flow-col sm:auto-cols-fr sm:grid-cols-none"}`}>
              {people.map((k) => (
                <Link key={k.id} to={k.to} className={`flex items-baseline gap-2 bg-surface px-4 py-3 transition-colors last:odd:col-span-2 hover:bg-sunken ${half ? "" : "sm:last:odd:col-span-1"}`}>
                  <span className="font-display text-[28px] font-extrabold leading-none tabular-nums text-ink">{k.count}</span>
                  <span className="text-[13px] text-ink-2">{k.label}</span>
                </Link>
              ))}
            </div>
          )}
          {notes.map((n) => (
            <Link key={n.text} to={n.to} className="flex min-h-11 items-center gap-3 border-t border-line px-4 py-2.5 text-[13px] text-ink-2 transition-colors hover:bg-sunken">
              <span className="min-w-0 flex-1 first-letter:uppercase">{n.text}</span>
              <ChevronRight size={16} className="shrink-0 text-ink-3" />
            </Link>
          ))}
        </>
      )}
    </section>
  );
}

function TripRow({ trip }: { trip: Trip }) {
  const { people, notes, isLoading } = useOpenLines(trip);
  // The two that come first say enough here; the event's page has them all.
  const all = [...people.map((k) => `${k.count} ${k.label}`), ...notes.map((n) => n.text)];
  const open = [...all.slice(0, 2), ...(all.length > 2 ? ["en meer"] : [])].join(", ").replace(", en meer", " en meer");
  return (
    <Link to={routes.admin.trip.view(trip.id)} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-sunken">
      <CalendarDays size={18} className="shrink-0 text-ink-3" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{trip.title}</span>
        <span className="block text-[13px] leading-snug text-ink-2">{trip.dateRange}{isLoading ? "" : trip.participants.length === 0 ? " · nog niemand aangemeld" : ` · ${open || "alles is geregeld"}`}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-ink-3" />
    </Link>
  );
}

/** Beheer opens here: your events with what is still open for each, and below them what is not about one event. */
export function AdminHomePage() {
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const { data: events = [], isLoading } = useCalendar();
  const { data: users = [] } = useAdminUsers();
  const { data: stats } = useAdminStats();
  const { data: expenses = [] } = useExpenses();
  const { data: members = [] } = useUsers();
  const { data: feedback = [] } = useAdminFeedback();
  const { data: announcements = [] } = useAdminAnnouncements();
  const [next, ...later] = useMemo(() => buildTrips(events).filter((t) => !isTripOver(t)), [events]);

  // An event leaves the lists above once it is over, but not while people still have to pay for it.
  const unpaid = useMemo(() => unpaidAfter(buildTrips(events), expenses, members), [events, expenses, members]);

  const newFeedback = feedback.filter((f) => f.status === "new").length;
  const live = announcements.filter((a) => a.active).length;
  const notes: Record<string, string | undefined> = {
    Leden: users.length > 0 ? `${users.filter((u) => u.is_active !== false).length}` : undefined,
    Feedback: newFeedback > 0 ? `${newFeedback} nieuw` : undefined,
    Aankondigingen: live > 0 ? `${live} aan` : undefined,
  };
  const hints: Record<string, string | undefined> = {
    "Alle lijsten": stats && `${countOf(stats.events, "evenement", "evenementen")} (ook geweest), ${countOf(stats.rides, "rit", "ritten")}, ${countOf(stats.meals, "activiteit", "activiteiten")}, parkeren`,
  };

  return (
    <AdminPage>
      <AdminHead title="Evenementen">
        <button type="button" aria-label="Nieuw evenement" onClick={() => navigate(routes.admin.events, { state: { action: "addEvent" } satisfies RouteActionState })} className="btn-primary shrink-0 px-4">Nieuw</button>
      </AdminHead>

      {/* On a computer every event shows its numbers, with what is not about one event beside them. */}
      <div className="space-y-5 xl:grid xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] xl:items-start xl:gap-6 xl:space-y-0">
      <div className="space-y-5">
      {isLoading ? (
        <div className="h-44 animate-pulse rounded-2xl bg-sunken" />
      ) : next ? (
        <NextTrip trip={next} />
      ) : (
        <div className="card-surface"><EmptyState compact icon={<CalendarDays size={22} />} title="Geen aankomende evenementen" /></div>
      )}

      {later.length > 0 && desktop && (
        <section aria-label="Later" className="grid grid-cols-2 items-start gap-5">
          {later.map((t) => <NextTrip key={t.id} trip={t} half />)}
        </section>
      )}
      {later.length > 0 && !desktop && (
        <section aria-label="Later" className="card-surface divide-y divide-line overflow-hidden">
          {later.map((t) => <TripRow key={t.id} trip={t} />)}
        </section>
      )}

      </div>

      <div className="space-y-5">
      {unpaid.length > 0 && (
        <section aria-labelledby="admin-unpaid" className="space-y-2">
          <p id="admin-unpaid" className="section-label">Geweest, nog niet alles betaald</p>
          <div className="card-surface divide-y divide-line overflow-hidden">
            {unpaid.map(({ trip, people, amount }) => (
              <Link key={trip.id} to={routes.admin.trip.view(trip.id, "people", "payment")} className="flex min-h-14 items-center gap-3 px-4 py-3 transition-colors hover:bg-sunken">
                <Wallet size={18} className="shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-semibold text-ink">{trip.title}</span>
                  <span className="block text-[13px] leading-snug text-ink-2">{trip.dateRange} · {people === 1 ? "1 persoon moet" : `${people} mensen moeten`} nog {formatAmount(amount)} betalen</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-ink-3" />
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* From lg these are in the sidebar as well. */}
      <section aria-labelledby="admin-general" className="space-y-2">
        <p id="admin-general" className="section-label">Algemeen</p>
        <div className="card-surface divide-y divide-line overflow-hidden">
          {ADMIN_SECTIONS.map(({ label, hint, icon: Icon, pages }) => (
            <Link key={label} to={pages[0].path} className="flex min-h-14 items-center gap-3 px-4 py-2.5 transition-colors hover:bg-sunken">
              <Icon size={18} className="shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold text-ink">{label}</span>
                <span className="block text-[13px] leading-snug text-ink-2">{hints[label] ?? hint}</span>
              </span>
              {notes[label] && <span className="shrink-0 text-[13px] tabular-nums text-ink-2">{notes[label]}</span>}
              <ChevronRight size={16} className="shrink-0 text-ink-3" />
            </Link>
          ))}
        </div>
      </section>
      </div>
      </div>
    </AdminPage>
  );
}
