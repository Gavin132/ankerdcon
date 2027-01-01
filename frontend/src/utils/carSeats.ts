import type { Ride } from "../types";

const KEY = "ankerd-car-seats";
export const DEFAULT_SEATS = 5;

/** A real car: a restaurant ride itself carries 99, its cars are in `restaurant_drivers`. */
const isCarSize = (n: number) => n >= 2 && n <= 7;

/** Remember the car size you just used, for the next ride you offer. */
export function rememberSeats(seats: number): void {
  if (!isCarSize(seats)) return;
  try {
    localStorage.setItem(KEY, String(seats));
  } catch {
    // storage unavailable (private mode): the last ride still gives the answer
  }
}

/** The car size to start a form with: what you chose last on this device, else that of your latest ride. */
export function usualSeats(rides: Ride[], isMine: (name: string) => boolean): number {
  try {
    const saved = Number(localStorage.getItem(KEY));
    if (isCarSize(saved)) return saved;
  } catch {
    // fall through to the rides
  }
  const mine = rides.flatMap((r) => [
    ...(r.vehicle_type === "Car" && isMine(r.driver) ? [{ at: r.departure_time ?? "", seats: r.total_seats }] : []),
    ...(r.restaurant_drivers ?? []).filter((d) => isMine(d.name)).map((d) => ({ at: r.departure_time ?? "", seats: d.seats })),
  ]);
  const latest = mine.filter((m) => isCarSize(m.seats)).sort((a, b) => b.at.localeCompare(a.at))[0];
  return latest?.seats ?? DEFAULT_SEATS;
}
