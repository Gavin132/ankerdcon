import { useState } from "react";
import { Car } from "lucide-react";
import { Button } from "../../../components/common/Button";
import { TripSheet } from "../../../components/trip/TripSheet";
import { SheetSection } from "../../../components/trip/SheetSection";
import { NamePicker } from "../../../components/common/NamePicker";
import { SeatPicker } from "../../../components/common/SeatPicker";
import { useCreateRide } from "../../../hooks/useRides";
import { useUsers } from "../../../hooks/useUsers";
import { toast } from "../../../store/toast.store";
import { carRegistrations } from "../../../utils/bringCar";
import type { Trip } from "../../../utils/trips";

/** Admins: registers a car, there and back, for somebody else: a placeholder profile, or a member who is not on the app yet. */
export function RegisterCarFor({ trip, drivers }: { trip: Trip; drivers: string[] }) {
  const { data: users = [] } = useUsers();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [seats, setSeats] = useState(4);
  const create = useCreateRide();

  async function register() {
    if (!name) return;
    if (drivers.some((d) => d.toLowerCase() === name.toLowerCase())) {
      toast("error", `${name} heeft al een auto bij dit evenement. Pas die aan bij Ritten.`);
      return;
    }
    try {
      for (const ride of carRegistrations(trip, name, seats, users)) await create.mutateAsync(ride);
      toast("success", `De auto van ${name} staat erbij, heen en terug.`);
      setOpen(false);
      setName("");
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Kon de auto niet aanmelden. Probeer opnieuw.");
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-primary min-w-0 flex-1 gap-2 px-3">
        <Car size={16} className="shrink-0" /> <span className="truncate">Auto voor een ander</span>
      </button>
      <TripSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Auto aanmelden voor iemand anders"
        subtitle={trip.title}
        footer={
          <Button className="w-full" onClick={register} disabled={!name} loading={create.isPending}>
            <Car size={16} /> Aanmelden
          </Button>
        }
      >
        <SheetSection className="space-y-4">
          <p className="text-[13px] text-ink-2">
            Voor wie geen app gebruikt of nog niet is ingesteld: kies een lid of een tijdelijk profiel. Heen en terug worden
            aangemaakt zonder tijd.
          </p>
          <div>
            <p className="field-label">Wie rijdt?</p>
            <NamePicker options={users.map((u) => u.name)} value={name} onChange={setName} placeholder="Zoek naam…" />
          </div>
          <SeatPicker value={seats} onChange={setSeats} label="Totaal aantal plekken in de auto" forOther />
        </SheetSection>
      </TripSheet>
    </>
  );
}
