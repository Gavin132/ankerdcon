import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { CalendarDays } from "lucide-react";
import { useCalendar } from "../../hooks/useCalendar";
import { useMyNames } from "../../hooks/useUsers";
import { routes } from "../../config/routes";
import { currentTripId, isTripTabId, tripIdOf, type TripTabId } from "../../utils/trips";
import { recentTrip } from "../../store/lastTrip";
import { EmptyState } from "../../components/common/EmptyState";
import { LoadingSpinner } from "../../components/common/LoadingSpinner";

function Loading() {
  return (
    <div className="flex items-center justify-center py-24">
      <LoadingSpinner />
    </div>
  );
}

/**
 * `/trip/:tab?` — the Event tab itself. Opens the current trip on the asked-for
 * sub-tab, or else on the page itself. Navigation state (e.g. the Hub asking
 * for the Restaurant rides) is passed along.
 */
export function CurrentTripRedirect() {
  const { tab } = useParams<{ tab?: string }>();
  const location = useLocation();
  const { data: events = [], isLoading } = useCalendar();
  const { myNames } = useMyNames();

  if (isLoading) return <Loading />;

  // Back from Financiën, the Event tab is still on the event you were looking at.
  const recent = recentTrip();
  const tripId = recent && events.some((e) => tripIdOf(e) === recent) ? recent : currentTripId(events, myNames);
  if (!tripId) {
    return (
      <EmptyState
        icon={<CalendarDays size={22} />}
        title="Nog geen evenementen gepland"
        action={
          <Link to={routes.calendar} className="text-xs font-semibold text-brand-text hover:underline">
            Bekijk de agenda
          </Link>
        }
      />
    );
  }

  const target: TripTabId = isTripTabId(tab) ? tab : "overview";
  return <Navigate to={routes.trip.view(tripId, target)} state={location.state} replace />;
}

/** `/trips/:tripId/transport` etc. from before sheets moved to `?sheet=` — same trip, sheet opened via the query param instead. */
export function TripLegacySubpageRedirect() {
  const { tripId = "", tab } = useParams<{ tripId: string; tab?: string }>();
  const target: TripTabId = isTripTabId(tab) ? tab : "overview";
  return <Navigate to={routes.trip.view(tripId, target)} replace />;
}

/** `/events/:id` (and its old hotel/cosplay sub-pages) — that day on its trip. */
export function EventDayRedirect({ tab = "overview" }: { tab?: TripTabId }) {
  const { id = "" } = useParams<{ id: string }>();
  const { data: events = [], isLoading } = useCalendar();

  if (isLoading) return <Loading />;

  const event = events.find((e) => e.id === id);
  if (!event) return <Navigate to={routes.trip.view(id, tab)} replace />; // TripLayout shows "niet gevonden"
  return <Navigate to={routes.trip.view(tripIdOf(event), tab, event.id)} replace />;
}

/** `/events/:id/hotel` from before the rework. */
export function EventRoomsRedirect() {
  return <EventDayRedirect tab="rooms" />;
}

/** `/events/:id/cosplays` from before the rework. */
export function EventCosplayRedirect() {
  return <EventDayRedirect tab="cosplay" />;
}
