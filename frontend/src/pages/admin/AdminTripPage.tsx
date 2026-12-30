import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { BedDouble, CalendarDays, ChevronDown, ChevronRight, Eye, Pencil, Trash2 } from "lucide-react";
import { routes, type AdminTripTab } from "../../config/routes";
import { EmptyState } from "../../components/common/EmptyState";
import { Segmented } from "../../components/common/Segmented";
import { useOpenPointsList } from "../../components/trip/useOpenPointsList";
import { useAdminDeleteEvent, useAdminEventDays, useAdminParking } from "../../hooks/useAdmin";
import { useCalendar } from "../../hooks/useCalendar";
import { useCosplays } from "../../hooks/useCosplays";
import { useMeals } from "../../hooks/useMeals";
import { useRides } from "../../hooks/useRides";
import { useTripOpenPoints } from "../../hooks/useTripOpenPoints";
import { useUsers } from "../../hooks/useUsers";
import { askConfirm } from "../../store/confirm.store";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { countOf } from "../../utils/format";
import type { OpenPointsFilter } from "../../utils/openPoints";
import { buildTrip, buildTrips, isTripOver, tripPeople, tripRides, tripWhen, type Trip } from "../../utils/trips";
import { AdminBetalingenPage } from "./AdminBetalingenPage";
import { AdminMealsPage } from "./AdminMealsPage";
import { AdminParkingPage } from "./AdminParkingPage";
import { AdminPlanningPage } from "./AdminPlanningPage";
import { AdminRidesPage } from "./AdminRidesPage";
import { AdminTicketsPage } from "./AdminTicketsPage";
import { TripEventEditor } from "./TripEventEditor";
import { AdminPage } from "./components/AdminPage";
import { BulkSignUp } from "./components/BulkSignUp";

const TABS: { value: AdminTripTab; label: string }[] = [
  { value: "people", label: "Mensen" },
  { value: "transport", label: "Vervoer" },
  { value: "tickets", label: "Tickets" },
  { value: "money", label: "Geld" },
  { value: "more", label: "Meer" },
];

const SHOWS: OpenPointsFilter[] = ["ride", "ticket", "room", "payment"];

/** Who still has to do what, and signing others up. */
function PeopleTab({ trip, show }: { trip: Trip; show: string | null }) {
  const { rows, isLoading } = useTripOpenPoints(trip);
  const { list, actions } = useOpenPointsList(trip, rows, SHOWS.find((s) => s === show));
  return (
    <div className="space-y-5">
      <section className="card-surface space-y-3 p-4">
        <p className="section-label">Wie moet nog wat</p>
        {isLoading ? <div className="h-40 animate-pulse rounded-xl bg-sunken" /> : <>{actions}{list}</>}
      </section>
      {!isTripOver(trip) && <BulkSignUp trip={trip} />}
    </div>
  );
}

type TransportView = "planning" | "rides" | "parking";

/** The planning of a trip that is over has nothing left to plan: then it is only the rides and the parking spots. */
function TransportTab({ trip }: { trip: Trip }) {
  const over = isTripOver(trip);
  const [view, setView] = useState<TransportView>(over ? "rides" : "planning");
  const { data: rides = [] } = useRides();
  const { data: meals = [] } = useMeals();
  const { data: spots = [] } = useAdminParking();
  const options: { value: TransportView; label: string }[] = [
    ...(over ? [] : [{ value: "planning" as const, label: "Planning" }]),
    { value: "rides", label: `Ritten (${tripRides(rides, meals, trip).length})` },
    { value: "parking", label: `Parkeren (${spots.filter((s) => s.trip_id === trip.id).length})` },
  ];
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Vervoer">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={view === o.value} onClick={() => setView(o.value)} className={`chip ${view === o.value ? "chip-on" : "chip-off"}`}>{o.label}</button>
        ))}
      </div>
      {view === "planning" ? <AdminPlanningPage trip={trip} /> : view === "rides" ? <AdminRidesPage trip={trip} /> : <AdminParkingPage trip={trip} />}
    </div>
  );
}

function MoreTab({ trip }: { trip: Trip }) {
  const navigate = useNavigate();
  const { data: days = [] } = useAdminEventDays();
  const remove = useAdminDeleteEvent();
  const eventId = days.find((d) => trip.eventIds.includes(d.id))?.event_id;

  async function deleteTrip() {
    if (!eventId) return;
    const ok = await askConfirm({
      title: `${trip.title} verwijderen?`,
      message: "Het evenement en alle dagen verdwijnen voor iedereen. Dit kan niet ongedaan worden gemaakt.",
      confirmLabel: "Verwijderen",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    try {
      await remove.mutateAsync(eventId);
      toast("success", `${trip.title} verwijderd.`);
      navigate(routes.admin.base, { replace: true });
    } catch (e) {
      toast("error", errorText(e, "Kon het evenement niet verwijderen. Probeer opnieuw."));
    }
  }

  return (
    <div className="space-y-5">
      {trip.isHotel && (
        <Link to={routes.trip.view(trip.id, "rooms")} className="card-surface-hover flex min-h-14 items-center gap-3 px-4 py-3">
          <BedDouble size={18} className="shrink-0 text-ink-3" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-ink">Kamers</span>
            <span className="block text-[13px] text-ink-2">Opent de kamers in de app</span>
          </span>
          <ChevronRight size={16} className="shrink-0 text-ink-3" />
        </Link>
      )}
      <section className="space-y-3">
        <p className="section-label">Activiteiten</p>
        <AdminMealsPage trip={trip} />
      </section>
      <button type="button" onClick={() => void deleteTrip()} disabled={!eventId || remove.isPending} className="btn-danger-soft w-full">
        <Trash2 size={16} /> Evenement verwijderen
      </button>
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
  const { data: cosplays = [] } = useCosplays();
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

  const outfits = cosplays.filter((c) => c.linked_event_ids.some((id) => trip.eventIds.includes(id))).length;
  const past = all.filter(isTripOver).reverse();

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
            {trip.dateRange} · {tripWhen(trip)} · {countOf(tripPeople(trip, users).length, "persoon", "mensen")}
            {outfits > 0 && ` · ${countOf(outfits, "cosplay", "cosplays")}`}
          </p>
        </div>
        <Link to={routes.trip.view(trip.id)} className="icon-btn shrink-0" aria-label="Bekijken in de app" title="Bekijken in de app"><Eye size={16} /></Link>
        <button type="button" onClick={() => setEditing(true)} className="icon-btn shrink-0" aria-label="Gegevens en dagen wijzigen" title="Gegevens en dagen wijzigen"><Pencil size={16} /></button>
      </div>

      <Segmented
        fill
        label="Onderdeel"
        value={tab}
        onChange={(t) => setParams(t === "people" ? {} : { tab: t }, { replace: true })}
        options={TABS}
        className="[&>button]:!px-1 sm:[&>button]:!px-3"
      />

      <div key={`${trip.id}-${tab}-${params.get("show") ?? ""}`}>
        {tab === "people" ? <PeopleTab trip={trip} show={params.get("show")} />
          : tab === "transport" ? <TransportTab trip={trip} />
          : tab === "tickets" ? <AdminTicketsPage trip={trip} />
          : tab === "money" ? <AdminBetalingenPage trip={trip} />
          : <MoreTab trip={trip} />}
      </div>

      {editing && <TripEventEditor eventIds={trip.eventIds} onClose={() => setEditing(false)} />}
    </AdminPage>
  );
}
