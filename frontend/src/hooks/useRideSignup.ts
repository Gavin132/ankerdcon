import { useClaimSeat, useLeaveSeat } from "./useRides";
import { useCurrentUser, useMyNames } from "./useUsers";
import { toast, toastUndo } from "../store/toast.store";
import { ownEntries, whoText } from "../utils/signup";
import type { Ride } from "../types";

/**
 * Getting in and out of a ride. Your own seat is one tap (with "Ongedaan maken"); other people are picked
 * in a sheet. Shared by the ride's row in Vervoer and the ride page.
 */
export function useRideSignup(ride: Ride | undefined) {
  const claim = useClaimSeat();
  const leave = useLeaveSeat();
  const { data: me } = useCurrentUser();
  const { myNames } = useMyNames();

  const mine = ownEntries(ride?.passengers ?? [], myNames);
  const isDriver = !!ride && !ride.is_public_transport && ownEntries([ride.driver], myNames).length > 0;
  // The driver is in the car already, and does not get out of it: they delete the ride.
  const onRide = !isDriver && mine.length > 0;
  const canJoinSelf = !!me && !!ride && !isDriver && mine.length === 0 && !ride.is_full;

  async function add(names: string[]): Promise<boolean> {
    if (!ride) return false;
    try {
      await claim.mutateAsync({ id: ride.id, payload: { user_names: names } });
      return true;
    } catch {
      toast("error", "Kon de plek niet vastleggen. Probeer opnieuw.");
      return false;
    }
  }

  async function remove(names: string[]): Promise<boolean> {
    if (!ride) return false;
    try {
      await leave.mutateAsync({ id: ride.id, payload: { user_names: names } });
      return true;
    } catch {
      toast("error", "Kon je niet uitschrijven. Probeer opnieuw.");
      return false;
    }
  }

  async function joinSelf() {
    if (!me || !ride || !(await add([me.name]))) return;
    toastUndo(ride.is_public_transport ? "Je reist mee." : `Je rijdt mee met ${ride.driver}.`, () => void remove([me.name]));
  }

  async function leaveSelf() {
    if (!me || !(await remove(mine))) return;
    toastUndo("Je bent uitgestapt.", () => void add([me.name]));
  }

  async function addOthers(names: string[]) {
    const ok = await add(names);
    if (ok) toast("success", `${whoText(names)} ${names.length === 1 ? "staat" : "staan"} in de rit!`);
    return ok;
  }

  async function removeOthers(names: string[]) {
    const ok = await remove(names);
    if (ok) toast("success", `${whoText(names)} ${names.length === 1 ? "is" : "zijn"} uitgestapt.`);
    return ok;
  }

  return {
    onRide,
    isDriver,
    canJoinSelf,
    joinSelf,
    leaveSelf,
    addOthers,
    removeOthers,
    joining: claim.isPending,
    leaving: leave.isPending,
    pending: claim.isPending || leave.isPending,
  };
}
