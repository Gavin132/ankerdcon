import { errorText } from "../../../utils/errorText";
import { useState } from "react";
import { Button } from "../../../components/common/Button";
import { TripSheet } from "../../../components/trip/TripSheet";
import { SheetSection } from "../../../components/trip/SheetSection";
import { NamePicker } from "../../../components/common/NamePicker";
import { Segmented } from "../../../components/common/Segmented";
import { SeatPicker } from "../../../components/common/SeatPicker";
import { useCreateRide } from "../../../hooks/useRides";
import { useUsers } from "../../../hooks/useUsers";
import { toast } from "../../../store/toast.store";
import { carRegistrations } from "../../../utils/bringCar";
import type { Trip } from "../../../utils/trips";

/** Admins: registers a car, there and back or one of the two, for somebody else: a placeholder profile, or a member who is not on the app yet. */
export function RegisterCarFor({ trip, drivers }: { trip: Trip; drivers: string[] }) {
  const { data: users = [] } = useUsers();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [seats, setSeats] = useState(4);
  const [way, setWay] = useState<"both" | "Inbound" | "Outbound">("both");
  const create = useCreateRide();

  async function register() {
    if (!name) {
      toast("error", "Kies eerst wie er rijdt.");
      return;
    }
    if (drivers.some((d) => d.toLowerCase() === name.toLowerCase())) {
      toast("error", `${name} heeft al een auto bij dit evenement. Pas die aan bij Ritten.`);
      return;
    }
    try {
      for (const ride of carRegistrations(trip, name, seats, users, way === "both" ? undefined : way)) await create.mutateAsync(ride);
      toast("success", `De auto van ${name} staat erbij, ${way === "both" ? "heen en terug" : way === "Inbound" ? "alleen heen" : "alleen terug"}.`);
      setOpen(false);
      setName("");
    } catch (e) {
      toast("error", errorText(e, "Kon de auto niet aanmelden. Probeer opnieuw."));
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-soft min-w-0 px-2">
        Auto voor een ander
      </button>
      <TripSheet
        open={open}
        onClose={() => { setOpen(false); setName(""); setSeats(4); setWay("both"); }}
        title="Auto voor een ander"
        dirty={!!name}
        footer={
          <Button className="w-full" onClick={register} loading={create.isPending}>
            Aanmelden
          </Button>
        }
      >
        <SheetSection className="space-y-4">
          <Segmented fill label="Welke kant op" value={way} onChange={setWay} options={[{ value: "both", label: "Heen en terug" }, { value: "Inbound", label: "Heen" }, { value: "Outbound", label: "Terug" }]} />
          <p className="text-[13px] text-ink-2">De tijd vult de bestuurder later in.</p>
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
