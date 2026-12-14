import { useState } from "react";
import { Car } from "lucide-react";
import { Button } from "../common/Button";
import { SeatPicker } from "../common/SeatPicker";
import { useCreateRide } from "../../hooks/useRides";
import { useUsualSeats } from "../../hooks/useUsualSeats";
import { rememberSeats } from "../../utils/carSeats";
import { useUsers } from "../../hooks/useUsers";
import { carRegistrations, driverDays } from "../../utils/bringCar";
import { toast } from "../../store/toast.store";
import { goesHomeDaily, type Trip } from "../../utils/trips";

/** "I'm bringing my car": only the seats are asked; the ride there and back get their time later. */
export function BringCar({ trip, driver }: { trip: Trip; driver: string }) {
  const [open, setOpen] = useState(false);
  const usualSeats = useUsualSeats();
  const [seats, setSeats] = useState(usualSeats);
  const create = useCreateRide();
  const { data: users = [] } = useUsers();
  const going = driverDays(trip, driver, users);
  const dayName = (i: number) => trip.days[i].date.toLocaleDateString("nl-NL", { weekday: "long" });
  const made = goesHomeDaily(trip)
    ? `Heen en terug op ${going.map(dayName).join(" en ")} worden aangemaakt.`
    : trip.days.length > 1
      ? `Heen op ${dayName(going[0])} en terug op ${dayName(going[going.length - 1])} worden aangemaakt.`
      : "Heen en terug worden aangemaakt.";

  async function register() {
    try {
      for (const ride of carRegistrations(trip, driver, seats, users)) await create.mutateAsync(ride);
      rememberSeats(seats);
      toast("success", "Je auto staat erbij. Vul later de vertrektijd in.");
      setOpen(false);
    } catch {
      toast("error", "Kon je auto niet aanmelden. Kijk welke rit er al staat en probeer opnieuw.");
    }
  }

  if (!open) {
    return (
      <div>
        <button type="button" onClick={() => { setSeats(usualSeats()); setOpen(true); }} className="btn-primary w-full">
          <Car size={16} /> Ik neem mijn auto mee
        </button>
        <p className="mt-1.5 text-center text-[12px] text-ink-3">Heen en terug in één keer, de tijd vul je later in.</p>
      </div>
    );
  }

  return (
    <div className="card-surface space-y-3 p-4">
      <p className="text-[13px] text-ink-2">
        {made}
        {" "}Tijd en vertrekpunt vul je later in.
      </p>
      <SeatPicker value={seats} onChange={setSeats} />
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Annuleren</Button>
        <Button size="sm" className="flex-1" onClick={register} loading={create.isPending}>Aanmelden</Button>
      </div>
    </div>
  );
}
