import { useEffect, useRef, useState } from "react";
import { ClosedRow } from "../trip/ClosedRow";
import { SheetRows } from "../trip/SheetRow";
import { Button } from "../common/Button";
import { SeatPicker } from "../common/SeatPicker";
import { useUpdateRide } from "../../hooks/useRides";
import { toast } from "../../store/toast.store";
import { isAfterMidnight, splitDateTime, toDateKey } from "../../utils/date";
import { showMissing } from "../../utils/missingField";
import { errorText } from "../../utils/errorText";
import type { Ride } from "../../types";

/** The driver says when and from where the car leaves, and how many fit in: the first time for a car registered without one, later to change it. */
export function FillInRide({ ride, onDone, onDirty }: {
  ride: Ride;
  onDone?: () => void;
  /** Something differs from what is saved: whoever holds this asks before it goes away. */
  onDirty?: (dirty: boolean) => void;
}) {
  const [time, setTime] = useState(() => (ride.time_known === false ? "" : splitDateTime(ride.departure_time)[1].slice(0, 5)));
  const [start, setStart] = useState(ride.start_location);
  const [seats, setSeats] = useState(ride.total_seats);
  const [end, setEnd] = useState(ride.end_location ?? "");
  const [parking, setParking] = useState(ride.parking_info ?? "");
  const [row, setRow] = useState<string | null>(null);
  const toggleRow = (key: string) => setRow((now) => (now === key ? null : key));
  /** A car registered without a time may get its place first. */
  const timeFollows = ride.time_known === false && !time;
  const form = useRef<HTMLDivElement>(null);
  const update = useUpdateRide();
  const dirty = end !== (ride.end_location ?? "") || parking !== (ride.parking_info ?? "") || start !== ride.start_location || seats !== ride.total_seats || time !== (ride.time_known === false ? "" : splitDateTime(ride.departure_time)[1].slice(0, 5));
  useEffect(() => { onDirty?.(dirty); }, [dirty, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);

  async function save() {
    if (showMissing(form.current)) return;
    try {
      // The day of the event it goes with, so a way home changed to 01:30 is the night after it.
      const [stored, before] = splitDateTime(ride.departure_time);
      let day = stored;
      const shift = ride.direction !== "Outbound" ? 0 : Number(isAfterMidnight(time)) - Number(ride.time_known !== false && isAfterMidnight(before));
      if (shift !== 0) {
        const date = new Date(`${stored}T12:00:00`);
        date.setDate(date.getDate() + shift);
        day = toDateKey(date);
      }
      await update.mutateAsync({ id: ride.id, payload: {
        departure_time: timeFollows ? `${stored}T${before}` : `${day}T${time}`,
        start_location: start.trim(),
        total_seats: seats,
        end_location: end.trim(),
        parking_info: parking.trim(),
        ...(timeFollows && { time_known: false as const }),
      } });
      toast("success", timeFollows ? "Opgeslagen. De tijd kan later." : "Rit opgeslagen.");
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
          <input id={`time-${ride.id}`} type="time" aria-required={ride.time_known !== false} className="input-field" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="min-w-0 flex-1">
          <label className="field-label" htmlFor={`start-${ride.id}`}>Vanaf</label>
          <input id={`start-${ride.id}`} type="text" aria-required="true" maxLength={200} className="input-field" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
      </div>
      {ride.direction === "Outbound" && isAfterMidnight(time) && <p className="field-hint">Na middernacht: dat is de nacht ná deze dag.</p>}
      <SeatPicker value={seats} onChange={setSeats} label="Plekken in de auto, voor deze rit" />
      <SheetRows label="Meer over de rit">
        <ClosedRow label="Naar" answer={end.split(",")[0]} open={row === "to"} onToggle={() => toggleRow("to")}>
          <input type="text" aria-label="Naar" maxLength={200} className="input-field" value={end} onChange={(e) => setEnd(e.target.value)} />
        </ClosedRow>
        <ClosedRow label="Parkeren" answer={parking} open={row === "parking"} onToggle={() => toggleRow("parking")}>
          <textarea aria-label="Parkeerinfo" rows={3} maxLength={500} className="input-field resize-none" value={parking} onChange={(e) => setParking(e.target.value)} />
        </ClosedRow>
      </SheetRows>
      <Button className="w-full" onClick={save} loading={update.isPending}>Opslaan</Button>
      <p className="text-[13px] text-ink-2">Wie meerijdt krijgt een bericht als de tijd of plek verandert.</p>
    </div>
  );
}
