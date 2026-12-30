import type { OpenPointsRow } from "../../utils/openPoints";
import type { Trip } from "../../utils/trips";
import { TripSheet } from "./TripSheet";
import { useOpenPointsList } from "./useOpenPointsList";

/** "Wie moet nog wat" over the event page, for admins. The same list is the first tab of the event in Beheer. */
export function OpenPointsSheet({ open, onClose, trip, rows }: { open: boolean; onClose: () => void; trip: Trip; rows: OpenPointsRow[] }) {
  const { list, actions, reset } = useOpenPointsList(trip, rows);
  return (
    <TripSheet open={open} onClose={() => { reset(); onClose(); }} title="Wie moet nog wat" subtitle={trip.title} footer={actions}>
      {list}
    </TripSheet>
  );
}
