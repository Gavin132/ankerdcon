import { useAssignToDriver, useClaimSeat, useLeaveRestaurantDriver, useLeaveSeat, useRemoveRide, useRides, useUnassignFromDriver } from "./useRides";
import { useAssignHotelRoom, useLeaveHotelRoom } from "./useCalendar";
import { useCancelRsvp, useMeals, useRsvpMeal } from "./useMeals";
import { useUsers } from "./useUsers";
import { askChoice } from "../store/confirm.store";
import { toast } from "../store/toast.store";
import { errorText } from "../utils/errorText";
import { groupPeople } from "../utils/people";
import { ridersOf, suggestCars } from "../utils/rehome";
import { hangsAnything, hangsOn, hangsText, type HangsOn } from "../utils/signOff";
import type { HotelRoom, Meal } from "../types";

/**
 * Signing off frees nothing by itself: the seat, the activities and the bed stay taken. So it is asked, once, and what is
 * given up goes through the same steps as doing it by hand, which is also what tells the drivers.
 */
export function useRelease() {
  const { data: rides = [] } = useRides();
  const { data: meals = [] } = useMeals();
  const { data: users = [] } = useUsers();
  const claim = useClaimSeat();
  const leaveSeat = useLeaveSeat();
  const removeRide = useRemoveRide();
  const rsvpMeal = useRsvpMeal();
  const cancelMeal = useCancelRsvp();
  const assignCar = useAssignToDriver();
  const unassignCar = useUnassignFromDriver();
  const leaveCar = useLeaveRestaurantDriver();
  const assignRoom = useAssignHotelRoom();
  const leaveRoom = useLeaveHotelRoom();

  /**
   * Asks what to do with what is left. Null: do not sign off after all. Else what to give up (nothing, when they keep it).
   * `mayTakeCars`: only the driver or an admin can take a car away.
   */
  async function ask(who: "me" | string[], input: { names: string[]; dayIds?: string[]; meal?: Meal; rooms?: HotelRoom[]; mayTakeCars: boolean }): Promise<HangsOn | "nothing" | null> {
    const found = hangsOn({ ...input, rides, meals, users });
    const left = input.mayTakeCars ? found : { ...found, cars: [] };
    if (!hangsAnything(left)) return "nothing";
    const answer = await askChoice({
      title: "Ook de rest vrijgeven?",
      message: `${hangsText(left, who)} Vrijgeven, zodat een ander die plek kan krijgen?`,
      confirmLabel: "Alles vrijgeven",
      altLabel: "Alleen afmelden",
      cancelLabel: "Annuleren",
    });
    return answer === "no" ? null : answer === "alt" ? "nothing" : left;
  }

  /** Gives it all up. One that fails does not keep the others: it is said once, at the end. False when something is still theirs. */
  async function release(h: HangsOn, roomDayId?: string): Promise<boolean> {
    const steps: (() => Promise<unknown>)[] = [
      ...h.seats.map(({ on, names }) => () => leaveSeat.mutateAsync({ id: on.id, payload: { user_names: names } })),
      ...h.cars.map((ride) => () => {
        const to = suggestCars(ride, rides, users);
        return removeRide.mutateAsync({ id: ride.id, moves: ridersOf(ride, users).filter((n) => to[n]).map((name) => ({ name, ride_id: to[name] })) });
      }),
      ...h.mealSeats.map(({ on, names, driver }) => async () => {
        if (driver) await unassignCar.mutateAsync({ id: on.id, payload: { user_names: names } });
        await leaveSeat.mutateAsync({ id: on.id, payload: { user_names: names } });
      }),
      ...h.mealCars.map(({ on, driver }) => () => leaveCar.mutateAsync({ id: on.id, payload: { user_name: driver } })),
      ...h.meals.map(({ on, names }) => () => cancelMeal.mutateAsync({ id: on.id, payload: { user_names: names } })),
      ...h.rooms.flatMap(({ on, names }) => (roomDayId ? names.map((userName) => () => leaveRoom.mutateAsync({ eventId: roomDayId, roomId: on.id, userName })) : [])),
    ];
    let failed: unknown = null;
    for (const step of steps) {
      try {
        await step();
      } catch (e) {
        failed = e;
      }
    }
    if (failed) toast("error", errorText(failed, "Niet alles is vrijgegeven. Kijk bij Vervoer, de activiteiten en Hotel wat er nog staat."));
    return !failed;
  }

  /** Back in the same seats, activities and bed. A car that was taken away does not come back by itself. */
  async function restore(h: HangsOn, roomDayId?: string): Promise<void> {
    // Only the name somebody has now can be signed up; the lists may have had an older one.
    const now = (stored: string[]) => groupPeople(stored, users).map((p) => p.name);
    try {
      for (const { on, names } of h.meals) await rsvpMeal.mutateAsync({ id: on.id, payload: { user_names: now(names) } });
      for (const { on, names } of h.seats) await claim.mutateAsync({ id: on.id, payload: { user_names: now(names) } });
      for (const { on, names, driver } of h.mealSeats) {
        await claim.mutateAsync({ id: on.id, payload: { user_names: now(names) } });
        if (driver) await assignCar.mutateAsync({ id: on.id, payload: { user_names: now(names), driver_name: driver } });
      }
      if (roomDayId) for (const { on, names } of h.rooms) await assignRoom.mutateAsync({ eventId: roomDayId, roomId: on.id, userNames: now(names) });
    } catch (e) {
      toast("error", errorText(e, "Niet alles kon terug. Kijk of je plek er nog is."));
    }
  }

  const canRestore = (h: HangsOn | "nothing") => h === "nothing" || h.cars.length + h.mealCars.length === 0;

  return { ask, release, restore, canRestore };
}
