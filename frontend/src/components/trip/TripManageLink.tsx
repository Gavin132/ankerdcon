import { ClipboardCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { routes } from "../../config/routes";
import { useCurrentUser } from "../../hooks/useUsers";
import type { Trip } from "../../utils/trips";

/** The organiser's clipboard: opens this event in Beheer. Admins only, like Beheer itself. */
export function TripManageLink({ trip }: { trip: Trip }) {
  const { data: me } = useCurrentUser();
  if (!me?.is_admin) return null;
  return (
    <Link to={routes.admin.trip.view(trip.id)} title="Evenement regelen" aria-label="Evenement regelen" className="icon-btn">
      <ClipboardCheck size={18} />
    </Link>
  );
}
