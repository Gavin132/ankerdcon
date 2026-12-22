import { useEffect, useMemo } from "react";
import { TripSheet } from "../trip/TripSheet";
import { useRideForm } from "./useRideForm";
import { useCalendar } from "../../hooks/useCalendar";
import { useCurrentUser } from "../../hooks/useUsers";
import { buildTrip, tripIdOf, type Trip } from "../../utils/trips";
import { dayForDateKey } from "../../utils/transportView";
import type { CalendarEvent, Direction } from "../../types";

interface RideFormSheetProps {
  open: boolean;
  onClose: () => void;
  event: CalendarEvent;
  initialDirection: Direction;
  /** When the ride would leave (`datetime-local`): picks the day and fills in the time. */
  initialDeparture: string;
}

/** "Rit aanbieden" from the Hub: the same form as in Event › Vervoer, in a sheet of its own. */
export function RideFormSheet({ event, ...props }: RideFormSheetProps) {
  const { data: events = [] } = useCalendar();
  const trip = useMemo(() => buildTrip(events, tripIdOf(event)), [events, event]);
  return trip ? <Sheet trip={trip} {...props} /> : null;
}

function Sheet({ trip, open, onClose, initialDirection, initialDeparture }: Omit<RideFormSheetProps, "event"> & { trip: Trip }) {
  const { data: me } = useCurrentUser();
  const form = useRideForm(trip, () => onClose());

  // Filled in once on opening, not again while it is being edited.
  useEffect(() => {
    if (!open) return;
    form.open(initialDirection, dayForDateKey(trip.days, initialDeparture.slice(0, 10)), me?.name, initialDeparture.slice(11, 16));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialDirection]);

  return (
    <TripSheet open={open} onClose={onClose} guard title={form.title} subtitle={form.subtitle} footer={form.footer}>
      {form.body}
    </TripSheet>
  );
}
