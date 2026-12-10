import { useState } from "react";
import { Button } from "../common/Button";
import { useUpdateRide } from "../../hooks/useRides";
import { toast } from "../../store/toast.store";
import { splitDateTime } from "../../utils/date";
import type { Ride } from "../../types";

/** The driver of a car registered without a time says when and from where it leaves. */
export function FillInRide({ ride }: { ride: Ride }) {
  const [time, setTime] = useState("");
  const [start, setStart] = useState(ride.start_location);
  const update = useUpdateRide();

  async function save() {
    try {
      const [day] = splitDateTime(ride.departure_time);
      await update.mutateAsync({ id: ride.id, payload: { departure_time: `${day}T${time}`, start_location: start.trim() } });
      toast("success", "Vertrek opgeslagen.");
    } catch {
      toast("error", "Kon het vertrek niet opslaan. Probeer opnieuw.");
    }
  }

  return (
    <div className="space-y-2 rounded-xl border-1.5 border-line bg-paper p-3">
      <p className="font-semibold text-ink">Wanneer en waarvandaan vertrek je?</p>
      <div className="flex flex-wrap gap-2">
        <input type="time" aria-label="Vertrektijd" className="input-field w-32" value={time} onChange={(e) => setTime(e.target.value)} />
        <input
          type="text"
          aria-label="Vertrekpunt"
          placeholder="Vertrekpunt"
          maxLength={200}
          className="input-field min-w-0 flex-1"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </div>
      <Button size="sm" onClick={save} loading={update.isPending} disabled={!time || !start.trim()}>
        Opslaan
      </Button>
    </div>
  );
}
