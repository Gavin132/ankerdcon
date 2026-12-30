import { useClaimSeat, useAssignToDriver, useLeaveSeat, useUnassignFromDriver } from "./useRides";
import { useCancelRsvp, useRsvpMeal } from "./useMeals";
import { useCurrentUser, useMyNames } from "./useUsers";
import { toast, toastUndo } from "../store/toast.store";
import { errorText } from "../utils/errorText";
import { ownEntries } from "../utils/signup";
import type { Meal, Ride } from "../types";

/**
 * Putting people in and out of the cars of a restaurant ride. Shared by the
 * meal/ride detail page and the Vervoer sheet so both behave the same — in
 * particular, anyone getting into a car is also signed up for the meal.
 */
export function useRestaurantCars(ride: Ride, linkedMeal?: Meal) {
  const claimMutation = useClaimSeat();
  const assignMutation = useAssignToDriver();
  const unassignMutation = useUnassignFromDriver();
  const rsvpMealMutation = useRsvpMeal();
  const cancelRsvpMutation = useCancelRsvp();
  const leaveSeatMutation = useLeaveSeat();
  const { data: me } = useCurrentUser();
  const { myNames } = useMyNames();

  const attendees = linkedMeal ? (linkedMeal.participants ?? []) : ride.passengers;

  /** Anyone getting into a car is going to the meal, so put them on its list too. */
  async function ensureOnMeal(...names: string[]) {
    if (!linkedMeal) return;
    const missing = names.filter((name) => !(linkedMeal.participants ?? []).includes(name));
    if (missing.length > 0) await rsvpMealMutation.mutateAsync({ id: linkedMeal.id, payload: { user_names: missing } });
  }

  async function join(driverName: string, names: string[]): Promise<boolean> {
    if (names.length === 0) return false;
    try {
      await ensureOnMeal(...names);
      const unseated = names.filter((name) => !attendees.includes(name));
      if (unseated.length > 0) await claimMutation.mutateAsync({ id: ride.id, payload: { user_names: unseated } });
      await assignMutation.mutateAsync({ id: ride.id, payload: { user_names: names, driver_name: driverName } });
      toast(
        "success",
        names.length === 1 ? `${names[0]} rijdt mee met ${driverName}` : `${names.length} personen rijden mee met ${driverName}`,
      );
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon niet toewijzen. Probeer opnieuw."));
      return false;
    }
  }

  async function unassign(names: string[]): Promise<boolean> {
    if (names.length === 0) return false;
    try {
      await unassignMutation.mutateAsync({ id: ride.id, payload: { user_names: names } });
      toast("info", names.length === 1 ? `${names[0]} uitgestapt` : `${names.length} personen uitgestapt`);
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon niet verwijderen."));
      return false;
    }
  }

  /** Where you stand: the car you drive, the car you sit in, or neither. */
  const drivers = ride.restaurant_drivers ?? [];
  const drivingName = drivers.find((d) => ownEntries([d.name], myNames).length > 0)?.name;
  const seatedIn = drivers.find((d) => ownEntries(d.passengers, myNames).length > 0)?.name;

  async function moveSelf(name: string, driverName: string): Promise<boolean> {
    try {
      await assignMutation.mutateAsync({ id: ride.id, payload: { user_names: [name], driver_name: driverName } });
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon niet toewijzen. Probeer opnieuw."));
      return false;
    }
  }

  /** One tap into a car. Undo puts back what was there before: your old car, or nothing. */
  async function joinSelf(driverName: string) {
    if (!me) return;
    const name = ownEntries(attendees, myNames)[0] ?? me.name;
    const wasSeated = attendees.includes(name);
    const wasOnMeal = !linkedMeal || ownEntries(linkedMeal.participants ?? [], myNames).length > 0;
    const before = seatedIn;
    try {
      if (!wasOnMeal && linkedMeal) await rsvpMealMutation.mutateAsync({ id: linkedMeal.id, payload: { user_names: [name] } });
      if (!wasSeated) await claimMutation.mutateAsync({ id: ride.id, payload: { user_names: [name] } });
    } catch (e) {
      toast("error", errorText(e, "Kon niet toewijzen. Probeer opnieuw."));
      return;
    }
    if (!(await moveSelf(name, driverName))) return;
    toastUndo(`Je rijdt mee met ${driverName}.`, async () => {
      if (before) return void (await moveSelf(name, before));
      try {
        await unassignMutation.mutateAsync({ id: ride.id, payload: { user_names: [name] } });
        if (!wasSeated) await leaveSeatMutation.mutateAsync({ id: ride.id, payload: { user_names: [name] } });
        if (!wasOnMeal && linkedMeal) await cancelRsvpMutation.mutateAsync({ id: linkedMeal.id, payload: { user_names: [name] } });
      } catch (e) {
        toast("error", errorText(e, "Kon het niet terugdraaien."));
      }
    });
  }

  /** One tap out of the car you sit in. You stay signed up for the activity. */
  async function leaveSelf(driverName: string) {
    const driver = drivers.find((d) => d.name === driverName);
    const names = ownEntries(driver?.passengers ?? [], myNames);
    if (names.length === 0) return;
    try {
      await unassignMutation.mutateAsync({ id: ride.id, payload: { user_names: names } });
    } catch (e) {
      toast("error", errorText(e, "Kon niet verwijderen."));
      return;
    }
    toastUndo("Je bent uitgestapt.", () => void moveSelf(names[0], driverName));
  }

  const isPending =
    claimMutation.isPending || assignMutation.isPending || unassignMutation.isPending || rsvpMealMutation.isPending;

  return { attendees, ensureOnMeal, join, unassign, joinSelf, leaveSelf, drivingName, seatedIn, canActSelf: !!me, isPending };
}
