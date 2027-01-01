import { useClaimSeat, useLeaveSeat, useRides } from "./useRides";
import { useCurrentUser, useMyNames } from "./useUsers";
import { toast, toastUndo } from "../store/toast.store";
import { ownEntries, sameWayCar, whoText } from "../utils/signup";
import { errorText } from "../utils/errorText";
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
  // One car at a time: the one they already sit in that way that day. Their own cannot be left for another.
  const { data: rides = [] } = useRides();
  const current = ride && mine.length === 0 ? sameWayCar(ride, rides, myNames) : undefined;
  const drivesElsewhere = !!current && ownEntries([current.driver], myNames).length > 0;
  const canJoinSelf = !!me && !!ride && !isDriver && mine.length === 0 && !ride.is_full && !drivesElsewhere;

  async function add(names: string[], to = ride, change = false): Promise<boolean> {
    if (!to) return false;
    try {
      await claim.mutateAsync({ id: to.id, payload: { user_names: names, ...(change && { switch: true }) } });
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon de plek niet vastleggen. Probeer opnieuw."));
      return false;
    }
  }

  async function remove(names: string[]): Promise<boolean> {
    if (!ride) return false;
    try {
      await leave.mutateAsync({ id: ride.id, payload: { user_names: names } });
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon je niet uitschrijven. Probeer opnieuw."));
      return false;
    }
  }

  async function joinSelf() {
    if (!me || !ride) return;
    const from = current;
    if (!(await add([me.name], ride, !!from))) return;
    if (from) {
      toastUndo(`Je rijdt nu mee met ${ride.driver}, niet meer met ${from.driver}.`, () => void add([me.name], from, true));
      return;
    }
    // A train and a car the same way: allowed, but nobody means to.
    const both = rides.find((r) => r.id !== ride.id && r.direction === ride.direction && r.linked_event_id === ride.linked_event_id && r.is_public_transport !== ride.is_public_transport && ownEntries([r.driver, ...r.passengers], myNames).length > 0);
    if (both && ride.direction !== "Restaurant") toast("info", both.is_public_transport ? "Je staat ook nog bij het ov die kant op. Stap daar uit als je met de auto gaat." : `Je staat ook nog in de auto van ${both.driver} die kant op. Stap daar uit als je met het ov gaat.`);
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

  /** The driver takes somebody out on one tap, so it has a way back. */
  async function takeOut(name: string) {
    if (await remove([name])) toastUndo(`${name} zit niet meer in de auto.`, () => void add([name]));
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
    drivesElsewhere,
    joinLabel: current ? "Overstappen" : "Instappen",
    joinSelf,
    leaveSelf,
    addOthers,
    removeOthers,
    takeOut,
    joining: claim.isPending,
    leaving: leave.isPending,
    pending: claim.isPending || leave.isPending,
  };
}
