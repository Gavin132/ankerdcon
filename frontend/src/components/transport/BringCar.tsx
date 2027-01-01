import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { SeatPicker } from "../common/SeatPicker";
import { ToggleRow } from "../common/ToggleRow";
import { useCreateRide } from "../../hooks/useRides";
import { useUsualSeats } from "../../hooks/useUsualSeats";
import { rememberSeats } from "../../utils/carSeats";
import { useUsers } from "../../hooks/useUsers";
import { carRegistrations, driverDays } from "../../utils/bringCar";
import { toast } from "../../store/toast.store";
import { goesHomeDaily, type Trip } from "../../utils/trips";

type Leg = "Inbound" | "Outbound";

/**
 * "I'm bringing my car": only the seats are asked; the rides get their time later. Started from one way (`leg`, "Ik rijd"
 * under Heen or Terug) it makes that way only, and the other one too when it is switched on.
 */
export function useBringCar(trip: Trip, driver: string, onDone: () => void) {
  const usualSeats = useUsualSeats();
  const [seats, setSeats] = useState(usualSeats);
  const [leg, setLeg] = useState<Leg | null>(null);
  const [both, setBoth] = useState(true);
  const only = both || !leg ? undefined : leg;
  const create = useCreateRide();
  const { data: users = [] } = useUsers();
  const going = driverDays(trip, driver, users);
  const dayName = (i: number) => trip.days[i].date.toLocaleDateString("nl-NL", { weekday: "long" });
  const made = only
    ? goesHomeDaily(trip)
      ? `${only === "Inbound" ? "De heenrit" : "De terugrit"} op ${going.map(dayName).join(" en ")} wordt aangemaakt.`
      : trip.days.length > 1
        ? `${only === "Inbound" ? "De heenrit" : "De terugrit"} op ${dayName(only === "Inbound" ? going[0] : going[going.length - 1])} wordt aangemaakt.`
        : `${only === "Inbound" ? "De heenrit" : "De terugrit"} wordt aangemaakt.`
    : goesHomeDaily(trip)
    ? `Heen en terug op ${going.map(dayName).join(" en ")} worden aangemaakt.`
    : trip.days.length > 1
      ? `Heen op ${dayName(going[0])} en terug op ${dayName(going[going.length - 1])} worden aangemaakt.`
      : "Heen en terug worden aangemaakt.";

  async function register() {
    try {
      for (const ride of carRegistrations(trip, driver, seats, users, only)) await create.mutateAsync(ride);
      rememberSeats(seats);
      toast("success", "Je auto staat erbij. Vul later de vertrektijd in.");
      onDone();
    } catch (e) {
      toast("error", errorText(e, "Kon je auto niet aanbieden. Kijk welke rit er al staat en probeer opnieuw."));
    }
  }

  /** Fresh for a new offer: from one way, or (null) there and back. */
  function start(from: Leg | null) {
    setSeats(usualSeats());
    setLeg(from);
    setBoth(!from);
  }

  return { seats, setSeats, start, leg, both, setBoth, made, register, pending: create.isPending };
}

/** What the quick way asks: the seats. The button that sends it sits in the sheet's footer. */
export function BringCarFields({ car, canBoth }: {
  car: ReturnType<typeof useBringCar>;
  /** You drive nothing the other way yet, so that way can be offered along with it. */
  canBoth: boolean;
}) {
  return (
    <div className="space-y-3">
      <SeatPicker value={car.seats} onChange={car.setSeats} />
      {car.leg && canBoth && (
        <ToggleRow label={car.leg === "Inbound" ? "Ik rijd ook terug" : "Ik rijd ook heen"} checked={car.both} onChange={() => car.setBoth(!car.both)} />
      )}
      {/* Under the switch, because the switch changes it. */}
      <p aria-live="polite" className="text-[13px] text-ink-2">
        {car.made}
        {" "}Tijd en vertrekpunt vul je later in.
      </p>
    </div>
  );
}
