import { errorText } from "../../../utils/errorText";
import { useEffect, useState } from "react";
import { Button } from "../../../components/common/Button";
import { DayChips } from "../../../components/trip/DayChips";
import { NamePicker } from "../../../components/common/NamePicker";
import { useAdminBulkRsvpEvent, useAdminUsers } from "../../../hooks/useAdmin";
import { toast } from "../../../store/toast.store";
import { countOf } from "../../../utils/format";
import { groupPeople, isIn } from "../../../utils/people";
import type { Trip } from "../../../utils/trips";
import { AdminDrawer } from "../AdminDrawer";

/** Signs other people up for the whole event, or for one day of it. */
export function BulkSignUp({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const { data: users = [] } = useAdminUsers();
  const bulkRsvp = useAdminBulkRsvpEvent();
  const [dayId, setDayId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  // Closed without saving: the next time starts empty.
  useEffect(() => { if (!open) { setSelected([]); setDayId(null); } }, [open]);

  const days = trip.days.filter((d) => !dayId || d.ev.id === dayId);
  /** Whether somebody is on a day, under any name they are stored by. */
  const isOn = (name: string, participants: string[]) =>
    groupPeople([name], users).every((p) => isIn(p, new Set(participants.map((n) => n.toLowerCase()))));
  const options = users.filter((u) => u.is_active !== false && !days.every((d) => isOn(u.name, d.ev.participants))).map((u) => u.name);
  const picked = selected.filter((n) => options.includes(n));

  async function submit() {
    if (picked.length === 0) {
      toast("error", "Kies eerst wie je wilt aanmelden.");
      return;
    }
    try {
      for (const day of days) {
        const missing = picked.filter((n) => !isOn(n, day.ev.participants));
        if (missing.length > 0) await bulkRsvp.mutateAsync({ dayId: day.ev.id, userNames: missing });
      }
      toast("success", `${countOf(picked.length, "persoon", "mensen")} aangemeld.`);
      setSelected([]);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon niet iedereen aanmelden. Kijk wie er op de lijst staat en probeer het opnieuw."));
    }
  }

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={picked.length > 0}
      title="Anderen aanmelden"
      footer={options.length > 0 && <Button className="w-full" loading={bulkRsvp.isPending} onClick={() => void submit()}>{picked.length > 1 ? `${picked.length} mensen aanmelden` : "Aanmelden"}</Button>}
    >
      <div className="space-y-6">
        {trip.days.length > 1 && <DayChips days={trip.days} value={dayId} onChange={setDayId} allowAll />}
        {options.length === 0
          ? <p className="text-[15px] text-ink-2">Iedereen is al aangemeld.</p>
          : <NamePicker multiple options={options} value={picked} onChange={setSelected} placeholder="Zoek leden…" color="sky" />}
      </div>
    </AdminDrawer>
  );
}
