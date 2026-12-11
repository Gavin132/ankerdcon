import { useState } from "react";
import { Car } from "lucide-react";
import { Button } from "../../../components/common/Button";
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
      for (const ride of carRegistrations(trip, name, seats)) await create.mutateAsync(ride);
      toast("success", `De auto van ${name} staat erbij, heen en terug.`);
      setOpen(false);
      setName("");
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Kon de auto niet aanmelden. Probeer opnieuw.");
    }
  }

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn-secondary w-full">
        <Car size={16} /> Auto aanmelden voor iemand anders
      </button>
    );
  }
  return (
    <div className="card-surface space-y-3 p-4">
      <p className="text-[13px] text-ink-2">
        Voor wie geen app gebruikt of nog niet is ingesteld: kies een lid of een tijdelijk profiel. Heen en terug worden
        aangemaakt zonder tijd.
      </p>
      <NamePicker options={users.map((u) => u.name)} value={name} onChange={setName} placeholder="Zoek naam…" />
      <SeatPicker value={seats} onChange={setSeats} label="Totaal aantal plekken in de auto" />
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Annuleren</Button>
        <Button size="sm" className="flex-1" onClick={register} disabled={!name} loading={create.isPending}>Aanmelden</Button>
      </div>
    </div>
  );
}
