import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CalendarDays, CheckCircle2, ChevronDown } from "lucide-react";
import { routes, type AdminTripTab } from "../../config/routes";
import { EmptyState } from "../../components/common/EmptyState";
import { Segmented } from "../../components/common/Segmented";
import { UserAvatar } from "../../components/common/UserAvatar";
import { OpenPointsSheet } from "../../components/trip/OpenPointsSheet";
import { SheetDanger } from "../../components/trip/SheetDanger";
import { SheetRow } from "../../components/trip/SheetRow";
import { useAdminDeleteEvent, useAdminEventDays, useAdminParking } from "../../hooks/useAdmin";
import { useIsDesktop } from "../../hooks/useIsWideScreen";
import { useCalendar } from "../../hooks/useCalendar";
import { useCosplays } from "../../hooks/useCosplays";
import { useMeals } from "../../hooks/useMeals";
import { useRides } from "../../hooks/useRides";
import { useTripOpenPoints } from "../../hooks/useTripOpenPoints";
import { useUsers } from "../../hooks/useUsers";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { countOf } from "../../utils/format";
import { OPEN_POINT_FILTERS, openPointsLine, peopleMissing, type OpenPointsFilter } from "../../utils/openPoints";
import { tripCars } from "../../utils/tripCars";
import { buildTrip, buildTrips, isTripOver, tripMeals, tripPeople, type Trip } from "../../utils/trips";
import { AdminBetalingenPage } from "./AdminBetalingenPage";
import { AdminMealsPage } from "./AdminMealsPage";
import { AdminParkingPage } from "./AdminParkingPage";
import { AdminPlanningPage, type TransportView } from "./AdminPlanningPage";
import { AdminRidesPage } from "./AdminRidesPage";
import { AdminTicketsPage } from "./AdminTicketsPage";
import { TripEventEditor } from "./TripEventEditor";
import { AdminPage } from "./components/AdminPage";
import { AdminBack, AdminPick, AdminRows } from "./components/AdminRows";
import { OpenPointsTable } from "./components/OpenPointsTable";
import { BulkSignUp } from "./components/BulkSignUp";
import { GoingSheet } from "./components/GoingSheet";

const TABS: { value: AdminTripTab; label: string }[] = [
  { value: "people", label: "Mensen" },
  { value: "transport", label: "Vervoer" },
  { value: "tickets", label: "Tickets" },
  { value: "money", label: "Geld" },
  { value: "more", label: "Meer" },
];

const SHOWS: OpenPointsFilter[] = ["ride", "ticket", "room", "payment"];

/** Who still has to do what, to remind them, and signing others up. */
function PeopleTab({ trip, show }: { trip: Trip; show: string | null }) {
  const { rows, isLoading } = useTripOpenPoints(trip);
  const desktop = useIsDesktop();
  const [chosen, setChosen] = useState<OpenPointsFilter>(SHOWS.find((s) => s === show) ?? "all");
  const [reminding, setReminding] = useState(false);
  /** Tapped in the list: the message goes to them alone, unless others are ticked too. */
  const [who, setWho] = useState<string | null>(null);
  const remind = (name: string | null) => { setWho(name); setReminding(true); };
  const [adding, setAdding] = useState(false);
  const [going, setGoing] = useState(false);
  const { data: users = [] } = useUsers();
  // Nobody misses it (any more): show everything instead of an empty list.
  const filter = peopleMissing(rows, chosen).length > 0 ? chosen : "all";
  const shown = peopleMissing(rows, filter);
  const options = OPEN_POINT_FILTERS.map((f) => ({ value: f.id, count: peopleMissing(rows, f.id).length, name: f.id === "all" ? "Alles wat mist" : f.label })).filter((o) => o.count > 0);

  return (
    <div className="space-y-6">
      {isLoading ? <div className="h-40 animate-pulse rounded-xl bg-sunken" /> : rows.length === 0 ? (
        <p className="flex items-center gap-2 text-[15px] text-ink-2"><CheckCircle2 size={18} className="shrink-0 text-ok" /> Niemand hoeft nog iets te regelen.</p>
      ) : (
        <>
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <p className="flex min-w-0 items-baseline gap-2.5">
                <span className="font-display text-[40px] font-extrabold leading-none tabular-nums text-ink">{shown.length}</span>
                <span className="text-[15px] text-ink-2">{shown.length === 1 ? "moet nog iets" : "moeten nog iets"}</span>
              </p>
              <button type="button" onClick={() => remind(null)} className="btn-primary shrink-0 px-4">Herinneren</button>
            </div>
            {options.length > 2 && (
              <AdminPick label="Wat er mist" value={filter} onChange={setChosen} options={options.map((o) => ({ value: o.value, label: `${o.name} (${o.count})` }))} />
            )}
          </div>
          {/* The table shows everything a person misses, also what the choice above leaves out. */}
          {desktop ? (
            <OpenPointsTable all={rows} rows={rows.filter((r) => shown.some((s) => s.person.name === r.person.name))} onOpen={remind} />
          ) : <AdminRows>
            {shown.map((r) => (
              <SheetRow key={r.person.name} lead={<UserAvatar name={r.person.name} user={r.person.user} className="h-9 w-9 text-xs" />} title={r.person.name} sub={openPointsLine(r)} onClick={() => remind(r.person.name)} />
            ))}
          </AdminRows>}
        </>
      )}
      <AdminRows>
        <SheetRow title="Wie gaat er mee" sub="Bekijken, of iemand afmelden" right={tripPeople(trip, users).length} onClick={() => setGoing(true)} />
        {!isTripOver(trip) && <SheetRow title="Anderen aanmelden" sub="Voor alle dagen, of voor één dag" onClick={() => setAdding(true)} />}
      </AdminRows>

      <OpenPointsSheet open={reminding} onClose={() => setReminding(false)} trip={trip} rows={rows} title="Wie krijgt een bericht?" only={filter} onlyPerson={who} />
      <BulkSignUp trip={trip} open={adding} onClose={() => setAdding(false)} />
      <GoingSheet trip={trip} open={going} onClose={() => setGoing(false)} />
    </div>
  );
}

const TRANSPORT_VIEWS: TransportView[] = ["planning", "map", "visitors", "rides", "parking"];

/** The planning, and what opens from it (`view` in the address, so "back" returns). An event that is over has nothing left to plan. */
function TransportTab({ trip, view, onView }: { trip: Trip; view: string | null; onView: (view: string | null, replace?: boolean) => void }) {
  const over = isTripOver(trip);
  // There the map is on the planning itself.
  const desktop = useIsDesktop();
  const { data: spots = [] } = useAdminParking();
  const parked = spots.filter((s) => s.trip_id === trip.id).length;
  const home = over ? "rides" : "planning";
  const shown = TRANSPORT_VIEWS.find((v) => v === view && !(desktop && v === "map")) ?? home;
  const open = (v: TransportView, replace?: boolean) => onView(v === home ? null : v, replace);
  return (
    <div className="space-y-4">
      {shown !== home && <AdminBack label="Vervoer" onClick={() => onView(null)} />}
      {shown === "rides" ? (
        <>
          <AdminRidesPage trip={trip} />
          {over && <AdminRows><SheetRow title="Parkeerplekken" right={parked} onClick={() => open("parking")} /></AdminRows>}
        </>
      ) : shown === "parking" ? <AdminParkingPage trip={trip} />
        : <AdminPlanningPage trip={trip} view={shown} onView={open} parkedCars={parked} />}
    </div>
  );
}

function MoreTab({ trip, view, onView, onEdit }: { trip: Trip; view: string | null; onView: (view: string | null) => void; onEdit: () => void }) {
  const navigate = useNavigate();
  const desktop = useIsDesktop();
  const { data: days = [] } = useAdminEventDays();
  const { data: meals = [] } = useMeals();
  const { data: cosplays = [] } = useCosplays();
  const remove = useAdminDeleteEvent();
  const eventId = days.find((d) => trip.eventIds.includes(d.id))?.event_id;

  async function deleteTrip() {
    if (!eventId) return;
    try {
      await remove.mutateAsync(eventId);
      toast("success", `${trip.title} verwijderd.`);
      navigate(routes.admin.base, { replace: true });
    } catch (e) {
      toast("error", errorText(e, "Kon het evenement niet verwijderen. Probeer opnieuw."));
    }
  }

  if (view === "activities" && !desktop) {
    return (
      <div className="space-y-4">
        <AdminBack label="Meer" onClick={() => onView(null)} />
        <AdminMealsPage trip={trip} />
      </div>
    );
  }
  return (
    <div className="space-y-6 xl:grid xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] xl:items-start xl:gap-6 xl:space-y-0">
      <div className="space-y-6">
      <AdminRows>
        <SheetRow title="Gegevens en dagen" sub="Naam, plek, tickets, praktische info" onClick={onEdit} />
        {!desktop && <SheetRow title="Activiteiten" right={tripMeals(meals, trip).length} onClick={() => onView("activities")} />}
        {trip.hasCon && <SheetRow title="Cosplays" sub="Opent in de app" right={cosplays.filter((c) => c.linked_event_ids.some((id) => trip.eventIds.includes(id))).length} to={routes.trip.view(trip.id, "cosplay")} />}
        {trip.isHotel && <SheetRow title="Kamers" sub="Opent in de app" to={routes.trip.view(trip.id, "rooms")} />}
        <SheetRow title="Bekijken in de app" to={routes.trip.view(trip.id)} />
      </AdminRows>
      <div className="card-surface overflow-hidden px-5">
        <SheetDanger
          label="Evenement verwijderen"
          title={`${trip.title} verwijderen?`}
          message="Het evenement en alle dagen verdwijnen voor iedereen. Wie was aangemeld krijgt een bericht. Staan er nog ritten, activiteiten of uitgaven op, dan kan het niet: haal die eerst weg. Dit kan niet ongedaan worden gemaakt."
          disabled={!eventId || remove.isPending}
          onConfirm={() => void deleteTrip()}
        />
      </div>
      </div>
      {desktop && (
        <section className="space-y-2">
          <h2 className="section-label">Activiteiten</h2>
          <AdminMealsPage trip={trip} />
        </section>
      )}
    </div>
  );
}

/** Beheer > one event: everything about it in five tabs. The name on top switches to another event, on the same tab. */
export function AdminTripPage() {
  const { tripId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { data: events = [], isLoading } = useCalendar();
  const { data: users = [] } = useUsers();
  const { data: rides = [] } = useRides();
  const [editing, setEditing] = useState(false);
  const trip = useMemo(() => buildTrip(events, tripId), [events, tripId]);
  const all = useMemo(() => buildTrips(events), [events]);
  const tab = TABS.find((t) => t.value === params.get("tab"))?.value ?? "people";

  if (!trip) {
    return (
      <AdminPage>
        {isLoading ? <div className="h-40 animate-pulse rounded-2xl bg-sunken" /> : (
          <EmptyState icon={<CalendarDays size={22} />} title="Dit evenement bestaat niet meer" action={<Link to={routes.admin.base} className="btn-primary px-4">Naar de evenementen</Link>} />
        )}
      </AdminPage>
    );
  }

  // A part of a tab is a step further: "back" returns to the tab.
  const setView = (view: string | null, replace = !view) => setParams(view ? { tab, view } : { tab }, { replace });
  const past = all.filter(isTripOver).reverse();
  const { cars, seats } = tripCars(trip, rides, users);

  return (
    <AdminPage>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {/* The select lies over the name, so the name is the switch. */}
          <div className="relative rounded-lg focus-within:outline focus-within:outline-2 focus-within:outline-offset-4 focus-within:outline-brand-text">
            <h1 className="flex items-center gap-2 font-display text-[30px] font-extrabold uppercase leading-[0.95] text-ink md:text-[42px]">
              <span className="min-w-0 break-words">{trip.title}</span>
              <ChevronDown size={20} className="shrink-0 text-ink-3" aria-hidden />
            </h1>
            <select
              aria-label="Ander evenement kiezen"
              value={trip.id}
              onChange={(e) => navigate(routes.admin.trip.view(e.target.value, tab), { replace: true })}
              className="absolute inset-0 h-full min-h-11 w-full cursor-pointer text-base opacity-0"
            >
              <optgroup label="Aankomend">
                {all.filter((t) => !isTripOver(t)).map((t) => <option key={t.id} value={t.id}>{t.title} · {t.dateRange}</option>)}
              </optgroup>
              {past.length > 0 && (
                <optgroup label="Geweest">
                  {past.map((t) => <option key={t.id} value={t.id}>{t.title} · {t.dateRange}</option>)}
                </optgroup>
              )}
            </select>
          </div>
          <p className="mt-2 text-[13px] text-ink-2">
            {trip.dateRange} · {countOf(tripPeople(trip, users).length, "persoon", "mensen")} · {cars === 0 ? "nog geen auto's" : `${countOf(seats, "plek", "plekken")} in ${countOf(cars, "auto", "auto's")}`}
          </p>
        </div>
      </div>

      <Segmented
        fill
        label="Onderdeel"
        value={tab}
        onChange={(t) => setParams(t === "people" ? {} : { tab: t }, { replace: true })}
        options={TABS}
        className="xl:max-w-2xl [&>button]:!px-1 sm:[&>button]:!px-3"
      />

      <div key={`${trip.id}-${tab}-${params.get("show") ?? ""}`}>
        {tab === "people" ? <PeopleTab trip={trip} show={params.get("show")} />
          : tab === "transport" ? <TransportTab trip={trip} view={params.get("view")} onView={setView} />
          : tab === "tickets" ? <AdminTicketsPage trip={trip} />
          : tab === "money" ? <AdminBetalingenPage trip={trip} />
          : <MoreTab trip={trip} view={params.get("view")} onView={setView} onEdit={() => setEditing(true)} />}
      </div>

      {editing && <TripEventEditor eventIds={trip.eventIds} onClose={() => setEditing(false)} />}
    </AdminPage>
  );
}
