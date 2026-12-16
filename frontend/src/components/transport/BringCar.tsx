import { useState } from "react";
import { SeatPicker } from "../common/SeatPicker";
import { useCreateRide } from "../../hooks/useRides";
import { useUsualSeats } from "../../hooks/useUsualSeats";
import { rememberSeats } from "../../utils/carSeats";
import { useUsers } from "../../hooks/useUsers";
import { carRegistrations, driverDays } from "../../utils/bringCar";
import { toast } from "../../store/toast.store";
import { goesHomeDaily, type Trip } from "../../utils/trips";

/** "I'm bringing my car": only the seats are asked; the ride there and back get their time later. */
export function useBringCar(trip: Trip, driver: string, onDone: () => void) {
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
      onDone();
    } catch {
      toast("error", "Kon je auto niet aanbieden. Kijk welke rit er al staat en probeer opnieuw.");
    }
  }

  return { seats, setSeats, resetSeats: () => setSeats(usualSeats()), made, register, pending: create.isPending };
}

/** What the quick way asks: the seats. The button that sends it sits in the sheet's footer. */
export function BringCarFields({ made, seats, onSeats }: { made: string; seats: number; onSeats: (n: number) => void }) {
  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-2">
        {made}
        {" "}Tijd en vertrekpunt vul je later in.
      </p>
      <SeatPicker value={seats} onChange={onSeats} />
    </div>
  );
}
