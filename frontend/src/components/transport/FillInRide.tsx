import { useRef, useState } from "react";
import { Button } from "../common/Button";
import { SeatPicker } from "../common/SeatPicker";
import { useUpdateRide } from "../../hooks/useRides";
import { toast } from "../../store/toast.store";
import { splitDateTime } from "../../utils/date";
import { showMissing } from "../../utils/missingField";
import { errorText } from "../../utils/errorText";
import type { Ride } from "../../types";

/** The driver says when and from where the car leaves, and how many fit in: the first time for a car registered without one, later to change it. */
export function FillInRide({ ride, onDone }: { ride: Ride; onDone?: () => void }) {
  const [time, setTime] = useState(() => (ride.time_known === false ? "" : splitDateTime(ride.departure_time)[1].slice(0, 5)));
  const [start, setStart] = useState(ride.start_location);
  const [seats, setSeats] = useState(ride.total_seats);
  const form = useRef<HTMLDivElement>(null);
  const update = useUpdateRide();

  async function save() {
    if (showMissing(form.current)) return;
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
    <div ref={form} className="space-y-4">
      <div className="flex gap-3">
        <div className="w-32 shrink-0">
          <label className="field-label" htmlFor={`time-${ride.id}`}>Hoe laat</label>
          <input id={`time-${ride.id}`} type="time" aria-required="true" className="input-field" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="min-w-0 flex-1">
          <label className="field-label" htmlFor={`start-${ride.id}`}>Vanaf</label>
          <input id={`start-${ride.id}`} type="text" aria-required="true" maxLength={200} className="input-field" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
      </div>
      <SeatPicker value={seats} onChange={setSeats} label="Plekken in de auto, voor deze rit" />
      <Button className="w-full" onClick={save} loading={update.isPending}>Opslaan</Button>
      <p className="text-[13px] text-ink-2">Wie meerijdt krijgt een bericht als de tijd of plek verandert.</p>
    </div>
  );
}
