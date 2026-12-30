import { useState } from "react";
import { DayChips } from "../../../components/trip/DayChips";
import { NamePicker } from "../../../components/common/NamePicker";
import { useAdminBulkRsvpEvent, useAdminUsers } from "../../../hooks/useAdmin";
import { toast } from "../../../store/toast.store";
import { countOf } from "../../../utils/format";
import { groupPeople, isIn } from "../../../utils/people";
import type { Trip } from "../../../utils/trips";

/** Signs other people up for the whole event, or for one day of it. */
export function BulkSignUp({ trip }: { trip: Trip }) {
  const { data: users = [] } = useAdminUsers();
  const bulkRsvp = useAdminBulkRsvpEvent();
  const [dayId, setDayId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const days = trip.days.filter((d) => !dayId || d.ev.id === dayId);
  /** Whether somebody is on a day, under any name they are stored by. */
  const isOn = (name: string, participants: string[]) =>
    groupPeople([name], users).every((p) => isIn(p, new Set(participants.map((n) => n.toLowerCase()))));
  const options = users.filter((u) => u.is_active !== false && !days.every((d) => isOn(u.name, d.ev.participants))).map((u) => u.name);
  const picked = selected.filter((n) => options.includes(n));

  async function submit() {
    try {
      for (const day of days) {
        const missing = picked.filter((n) => !isOn(n, day.ev.participants));
        if (missing.length > 0) await bulkRsvp.mutateAsync({ dayId: day.ev.id, userNames: missing });
      }
      toast("success", `${countOf(picked.length, "persoon", "personen")} aangemeld.`);
      setSelected([]);
    } catch {
      toast("error", "Kon niet iedereen aanmelden. Kijk wie er op de lijst staat en probeer het opnieuw.");
    }
  }

  return (
    <section className="card-surface space-y-3 p-4">
      <p className="section-label">Anderen aanmelden</p>
      {trip.days.length > 1 && <DayChips days={trip.days} value={dayId} onChange={setDayId} allowAll />}
      {options.length === 0 ? (
        <p className="text-[13px] text-ink-2">Iedereen is al aangemeld.</p>
      ) : (
        <>
          <NamePicker multiple options={options} value={picked} onChange={setSelected} placeholder="Zoek leden om aan te melden…" color="sky" />
          <button type="button" onClick={submit} disabled={picked.length === 0 || bulkRsvp.isPending} className="btn-primary w-full">
            {bulkRsvp.isPending ? "Aanmelden…" : picked.length > 0 ? `${picked.length} aanmelden` : "Aanmelden"}
          </button>
        </>
      )}
    </section>
  );
}
