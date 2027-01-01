import { errorText } from "../utils/errorText";
import { useCancelRsvp, useRsvpMeal } from "./useMeals";
import { useRelease } from "./useRelease";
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
  const release = useRelease();

  const mine = ownEntries(meal?.participants ?? [], myNames);

  async function add(names: string[]): Promise<boolean> {
    if (!meal) return false;
    try {
      await rsvp.mutateAsync({ id: meal.id, payload: { user_names: names } });
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon je niet aanmelden. Probeer opnieuw."));
      return false;
    }
  }

  async function remove(names: string[]): Promise<boolean> {
    if (!meal) return false;
    try {
      await cancel.mutateAsync({ id: meal.id, payload: { user_names: names } });
      return true;
    } catch (e) {
      toast("error", errorText(e, "Kon de aanmelding niet annuleren. Probeer opnieuw."));
      return false;
    }
  }

  async function joinSelf() {
    if (!me || !(await add([me.name]))) return;
    toastUndo("Je bent aangemeld.", () => void remove([me.name]));
  }

  /** Off the activity, and out of the car that goes there when they say so. Null when they stay. */
  async function signOff(who: "me" | string[], names: string[]) {
    if (!meal) return null;
    const given = await release.ask(who, { names, meal, mayTakeCars: true });
    if (given === null || !(await remove(names))) return null;
    // What could not be given up is already said: then nobody is told it is all free.
    if (given !== "nothing" && !(await release.release(given))) return null;
    return given;
  }

  async function leaveSelf() {
    if (!me || mine.length === 0) return;
    const given = await signOff("me", mine);
    if (given === null) return;
    if (!release.canRestore(given)) toast("success", "Je bent afgemeld en je auto is weg.");
    else toastUndo("Je bent afgemeld.", async () => {
      if ((await add([me.name])) && given !== "nothing") await release.restore(given);
    });
  }

  async function addOthers(names: string[]) {
    const ok = await add(names);
    if (ok) toast("success", `${whoText(names)} ${names.length === 1 ? "is" : "zijn"} aangemeld.`);
    return ok;
  }

  async function removeOthers(names: string[]) {
    const ok = (await signOff(names, names)) !== null;
    if (ok) toast("success", `${whoText(names)} ${names.length === 1 ? "is" : "zijn"} afgemeld.`);
    return ok;
  }

  return { joinSelf, leaveSelf, addOthers, removeOthers, joining: rsvp.isPending, leaving: cancel.isPending, pending: rsvp.isPending || cancel.isPending };
}
