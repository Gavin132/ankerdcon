import { useState } from "react";
import { Button } from "../common/Button";
import { useRideLate } from "../../hooks/useRides";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useMyNames, useUsers } from "../../hooks/useUsers";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { listNames } from "../../utils/format";
import { findUser } from "../../utils/people";
import { getRideStatus } from "../../utils/rides";
import { todayKey } from "../../utils/date";
import type { Ride } from "../../types";

const MINUTES = [5, 10, 15, 30];

/** The names in your own car: to an activity several cars share one ride. */
function carWith(ride: Ride, isMine: (name: string) => boolean): string[] {
  const cars = ride.direction === "Restaurant"
    ? (ride.restaurant_drivers ?? []).map((c) => [c.name, ...c.passengers])
    : [[ride.driver, ...ride.passengers]];
  return cars.find((c) => c.some(isMine)) ?? [];
}

/** On the day itself: tell the others in your car that you are later, without having to look up a number. */
export function LateCard({ ride }: { ride: Ride }) {
  const viewer = useIsViewer();
  const { isMine } = useMyNames();
  const { data: users = [] } = useUsers();
  const late = useRideLate();
  const [minutes, setMinutes] = useState<number | null>(null);

  const others = [...new Set(carWith(ride, isMine).filter((n) => !isMine(n)).map((n) => findUser(users, n)?.name ?? n))];
  const { status, minutesUntil } = getRideStatus(ride.departure_time);
  // Or shortly before it: a ride at half past midnight is the next day, and you know at ten to twelve that you are late.
  const soon = ride.departure_time.replace(" ", "T").slice(0, 10) === todayKey() || minutesUntil <= 6 * 60;
  if (viewer || ride.is_public_transport || !soon || status === "past" || others.length === 0) return null;

  async function send() {
    if (!minutes) return;
    try {
      await late.mutateAsync({ id: ride.id, minutes });
      toast("success", `${listNames(others)} ${others.length === 1 ? "krijgt" : "krijgen"} een bericht.`);
      setMinutes(null);
    } catch (e) {
      toast("error", errorText(e, "Kon het bericht niet sturen. Probeer opnieuw."));
    }
  }

  return (
    <section className="card-surface space-y-3 p-4">
      <h2 className="text-[15px] font-semibold text-ink">Ben je later?</h2>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Hoeveel later">
        {MINUTES.map((m) => (
          <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(minutes === m ? null : m)} className={`chip ${minutes === m ? "chip-on" : "chip-off"}`}>
            {m} min
          </button>
        ))}
      </div>
      {minutes && (
        <Button className="w-full" loading={late.isPending} onClick={() => void send()}>
          <span className="truncate">Laat het {listNames(others)} weten</span>
        </Button>
      )}
    </section>
  );
}
