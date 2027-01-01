import { useState } from "react";
import { UserAvatar } from "../../../components/common/UserAvatar";
import { DayChips } from "../../../components/trip/DayChips";
import { SheetRow, SheetRows } from "../../../components/trip/SheetRow";
import { useTripRsvp } from "../../../hooks/useTripRsvp";
import { useUsers } from "../../../hooks/useUsers";
import { groupPeople, isIn, type Person } from "../../../utils/people";
import { stayNote } from "../../../utils/planning";
import { tripPeople, type Trip } from "../../../utils/trips";
import { AdminDrawer } from "../AdminDrawer";

/** Everybody who goes, and signing them off: for the whole event, or for one day of it. Their seat and bed go the same way as when they do it themselves. */
export function GoingSheet({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const { data: users = [] } = useUsers();
  const { manageRsvp } = useTripRsvp();
  const [dayId, setDayId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const day = trip.days.find((d) => d.ev.id === dayId);
  // Always with every name they are on the event by: on another day it can be an older one.
  const everybody = tripPeople(trip, users);
  const people = day ? everybody.filter((p) => groupPeople(day.ev.participants, users).some((q) => isIn(p, q.identities))) : everybody;

  async function signOff(person: Person) {
    setBusy(true);
    try {
      await manageRsvp(trip, "leave", person.names, day ? [day.ev.id] : trip.days.map((d) => d.ev.id));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminDrawer open={open} onClose={() => { setDayId(null); onClose(); }} title="Wie gaat er mee" subtitle={trip.title}>
      <div className="space-y-4">
        {trip.days.length > 1 && <DayChips days={trip.days} value={dayId} onChange={setDayId} allowAll />}
        {people.length === 0 ? <p className="text-[15px] text-ink-2">Er is nog niemand aangemeld.</p> : (
          <SheetRows label="Aangemeld">
            {people.map((p) => (
              <SheetRow
                key={p.name}
                lead={<UserAvatar name={p.name} user={p.user} className="h-9 w-9 text-xs" />}
                title={p.name}
                sub={stayNote(trip, p)}
                action={
                  <button type="button" disabled={busy} onClick={() => void signOff(p)} aria-label={`${p.name} afmelden${day ? " voor deze dag" : ""}`} className="hit-area text-[13px] font-semibold text-bad hover:underline disabled:opacity-50">
                    Afmelden
                  </button>
                }
              />
            ))}
          </SheetRows>
        )}
      </div>
    </AdminDrawer>
  );
}
