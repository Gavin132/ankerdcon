import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "../common/Button";
import { UserAvatar } from "../common/UserAvatar";
import { SheetSection } from "../trip/SheetSection";
import { TripSheet } from "../trip/TripSheet";
import { useRemoveRide, useRides } from "../../hooks/useRides";
import { useUsers } from "../../hooks/useUsers";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { formatTime } from "../../utils/format";
import { findUser } from "../../utils/people";
import { carsInstead, overfullCar, ridersOf, suggestCars } from "../../utils/rehome";
import { isTimeOpen } from "../../utils/rides";
import type { Ride } from "../../types";

interface RemoveCarSheetProps {
  /** The rides of the car that goes: one, or the way there and back. Kept by the caller while the sheet closes. */
  rides: Ride[];
  open: boolean;
  onClose: () => void;
  onRemoved?: () => void;
  /** Over an admin drawer or another overlay that is no TripSheet. */
  stacked?: boolean;
}

/** A driver drops out: every passenger gets another car in the same step, already filled in where there is a seat. */
export function RemoveCarSheet({ rides, open, onClose, onRemoved, stacked }: RemoveCarSheetProps) {
  const { data: all = [] } = useRides();
  const { data: users = [] } = useUsers();
  const remove = useRemoveRide();
  // Only what was picked by hand; the rest follows the seats there are now.
  const [picked, setPicked] = useState<Record<string, Record<string, string>>>({});
  const nameOf = (stored: string) => findUser(users, stored)?.name ?? stored;

  const plans = rides.map((ride) => ({
    ride,
    cars: carsInstead(ride, all),
    choice: { ...suggestCars(ride, all), ...picked[ride.id] },
  }));
  const overfull = plans.map((p) => overfullCar(p.ride, all, p.choice)).find(Boolean);
  const without = [...new Set(plans.flatMap((p) => ridersOf(p.ride).filter((n) => !p.choice[n]).map(nameOf)))];
  const driver = rides[0] ? nameOf(rides[0].driver) : "";

  async function submit() {
    try {
      for (const { ride, choice } of plans) {
        // The first way can be gone already when the second one was refused.
        if (!all.some((r) => r.id === ride.id)) continue;
        await remove.mutateAsync({
          id: ride.id,
          moves: ridersOf(ride).filter((n) => choice[n]).map((name) => ({ name, ride_id: choice[name] })),
        });
      }
      toast("success", without.length > 0 ? "Auto verwijderd. Niet iedereen heeft een andere auto." : "Auto verwijderd, iedereen heeft een andere auto.");
      setPicked({});
      onClose();
      onRemoved?.();
    } catch (e) {
      toast("error", errorText(e, "Kon de auto niet verwijderen. Probeer opnieuw."));
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      stacked={stacked}
      title="Auto verwijderen"
      subtitle={`${driver} rijdt niet meer`}
      footer={
        <Button variant="danger" className="w-full" loading={remove.isPending} disabled={!!overfull} onClick={() => void submit()}>
          <Trash2 size={16} /> Verwijderen
        </Button>
      }
    >
      {plans.map(({ ride, cars, choice }) => (
        <SheetSection key={ride.id} className="space-y-2">
          <p className="text-[15px] font-semibold text-ink">
            {ridersOf(ride).length === 0
              ? `${ride.direction === "Inbound" ? "Heen" : "Terug"}: niemand rijdt mee`
              : `Wie rijdt ${ride.direction === "Inbound" ? "heen" : "terug"} met wie mee?`}
          </p>
          {ridersOf(ride).length > 0 && cars.length === 0 && (
            <p className="text-[13px] text-ink-2">Er is geen andere auto met plek. {ridersOf(ride).map(nameOf).join(", ")} moet{ridersOf(ride).length > 1 && "en"} zelf iets anders zoeken.</p>
          )}
          {cars.length > 0 && ridersOf(ride).map((name) => (
            <div key={name} className="flex items-center gap-3">
              <UserAvatar name={nameOf(name)} user={findUser(users, name)} className="h-8 w-8 shrink-0 text-[12px]" />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{nameOf(name)}</span>
              <select
                aria-label={`Andere auto voor ${nameOf(name)}`}
                value={choice[name] ?? ""}
                onChange={(e) => setPicked((p) => ({ ...p, [ride.id]: { ...p[ride.id], [name]: e.target.value } }))}
                className="input-field !w-[58%] shrink-0 !px-3"
              >
                <option value="">Geen andere auto</option>
                {cars.map((c) => (
                  <option key={c.id} value={c.id}>
                    {nameOf(c.driver)}{isTimeOpen(c) ? "" : `, ${formatTime(c.departure_time)}`} ({c.seats_left} vrij)
                  </option>
                ))}
              </select>
            </div>
          ))}
        </SheetSection>
      ))}
      <p role="status" className={`pt-4 text-[13px] leading-snug ${overfull ? "text-bad" : "text-ink-2"}`}>
        {overfull
          ? `Bij ${nameOf(overfull.driver)} is nog maar plek voor ${overfull.seats_left}. Kies voor iemand een andere auto.`
          : "Iedereen krijgt een bericht: in welke auto ze nu zitten, of dat de rit niet doorgaat."}
      </p>
    </TripSheet>
  );
}
