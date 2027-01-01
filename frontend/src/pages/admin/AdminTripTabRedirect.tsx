import { Navigate, useSearchParams } from "react-router-dom";
import { routes, type AdminTripTab } from "../../config/routes";
import { useCalendar } from "../../hooks/useCalendar";
import { buildTrips, isTripOver } from "../../utils/trips";

/** The pages that became tabs keep their address: it opens that tab, of the asked event (`?trip=`) or of the next one. */
export function AdminTripTabRedirect({ tab }: { tab: AdminTripTab }) {
  const [params] = useSearchParams();
  const { data: events = [], isLoading } = useCalendar();
  if (isLoading) return null;
  const id = params.get("trip") ?? buildTrips(events).find((t) => !isTripOver(t))?.id;
  return <Navigate to={id ? routes.admin.trip.view(id, tab) : routes.admin.base} replace />;
}
