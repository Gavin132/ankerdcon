import { useCancelRsvp, useRsvpMeal } from "./useMeals";
import { useCurrentUser, useMyNames } from "./useUsers";
import { toast, toastUndo } from "../store/toast.store";
import { ownEntries, whoText } from "../utils/signup";
import type { Meal } from "../types";

/** Signing up for an activity: yourself in one tap (with "Ongedaan maken"), other people picked in a sheet. */
export function useMealSignup(meal: Meal | undefined) {
  const rsvp = useRsvpMeal();
  const cancel = useCancelRsvp();
  const { data: me } = useCurrentUser();
  const { myNames } = useMyNames();

  const mine = ownEntries(meal?.participants ?? [], myNames);

  async function add(names: string[]): Promise<boolean> {
    if (!meal) return false;
    try {
      await rsvp.mutateAsync({ id: meal.id, payload: { user_names: names } });
      return true;
    } catch {
      toast("error", "Kon je niet aanmelden. Probeer opnieuw.");
      return false;
    }
  }

  async function remove(names: string[]): Promise<boolean> {
    if (!meal) return false;
    try {
      await cancel.mutateAsync({ id: meal.id, payload: { user_names: names } });
      return true;
    } catch {
      toast("error", "Kon de aanmelding niet annuleren. Probeer opnieuw.");
      return false;
    }
  }

  async function joinSelf() {
    if (!me || !(await add([me.name]))) return;
    toastUndo("Je bent aangemeld.", () => void remove([me.name]));
  }

  async function leaveSelf() {
    if (!me || mine.length === 0 || !(await remove(mine))) return;
    toastUndo("Je bent afgemeld.", () => void add([me.name]));
  }

  async function addOthers(names: string[]) {
    const ok = await add(names);
    if (ok) toast("success", `${whoText(names)} ${names.length === 1 ? "is" : "zijn"} aangemeld.`);
    return ok;
  }

  async function removeOthers(names: string[]) {
    const ok = await remove(names);
    if (ok) toast("success", `${whoText(names)} ${names.length === 1 ? "is" : "zijn"} afgemeld.`);
    return ok;
  }

  return { joinSelf, leaveSelf, addOthers, removeOthers, joining: rsvp.isPending, leaving: cancel.isPending, pending: rsvp.isPending || cancel.isPending };
}
