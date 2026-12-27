import { useState } from "react";
import { Button } from "../common/Button";
import { SeatPicker } from "../common/SeatPicker";
import { useUpdateRide } from "../../hooks/useRides";
import { toast } from "../../store/toast.store";
import { splitDateTime } from "../../utils/date";
import { errorText } from "../../utils/errorText";
import type { Ride } from "../../types";

/** The driver says when and from where the car leaves, and how many fit in: the first time for a car registered without one, later to change it. */
export function FillInRide({ ride, onDone }: { ride: Ride; onDone?: () => void }) {
  const [time, setTime] = useState(() => (ride.time_known === false ? "" : splitDateTime(ride.departure_time)[1].slice(0, 5)));
  const [start, setStart] = useState(ride.start_location);
  const [seats, setSeats] = useState(ride.total_seats);
  const update = useUpdateRide();

  async function save() {
    try {
      const [day] = splitDateTime(ride.departure_time);
      await update.mutateAsync({ id: ride.id, payload: { departure_time: `${day}T${time}`, start_location: start.trim(), total_seats: seats } });
      toast("success", "Rit opgeslagen.");
      onDone?.();
    } catch (e) {
      toast("error", errorText(e, "Kon de rit niet opslaan. Probeer opnieuw."));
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
          className="input-field min-w-[8rem] flex-1"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </div>
      <SeatPicker value={seats} onChange={setSeats} label="Plekken in de auto, voor deze rit" />
      <p className="text-[12px] text-ink-3">Wie meerijdt krijgt een bericht als de tijd of plek verandert.</p>
      <div className="flex gap-2">
        {onDone && (
          <Button size="sm" variant="secondary" onClick={onDone}>
            Annuleren
          </Button>
        )}
        <Button size="sm" onClick={save} loading={update.isPending} disabled={!time || !start.trim()}>
          Opslaan
        </Button>
      </div>
    </div>
  );
}
