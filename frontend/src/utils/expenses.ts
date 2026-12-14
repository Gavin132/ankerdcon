import type { Expense } from "../types";
import { isOwnName } from "./people";

/** What nobody has put their name on yet, of a bill where everyone fills in their own ("Zelf"): the total minus the
 * shares. It is still to be paid, however settled the shares that do exist are. 0 for every other split. */
export function unclaimedAmount(expense: Expense): number {
  if (!expense.open_split) return 0;
  const shared = expense.shares.reduce((sum, s) => sum + Math.round(s.amount * 100), 0);
  return Math.max(0, Math.round(expense.amount * 100) - shared) / 100;
}

/** Whether a bill belongs in somebody's own list: they paid it, have a share in it, or may still have to fill in their
 * part of it. The last counts only for their own events when the bill is linked to one (`eventPeople`). */
export function concernsMember(expense: Expense, myNames: string[], eventPeople: string[] | undefined): boolean {
  const mine = (name: string) => isOwnName(myNames, name);
  if (mine(expense.paid_by) || expense.shares.some((s) => mine(s.participant))) return true;
  return unclaimedAmount(expense) > 0 && (!eventPeople || eventPeople.some(mine));
}
