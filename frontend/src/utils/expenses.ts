import type { Expense } from "../types";

/** What nobody has put their name on yet, of a bill where everyone fills in their own ("Zelf"): the total minus the
 * shares. It is still to be paid, however settled the shares that do exist are. 0 for every other split. */
export function unclaimedAmount(expense: Expense): number {
  if (!expense.open_split) return 0;
  const shared = expense.shares.reduce((sum, s) => sum + Math.round(s.amount * 100), 0);
  return Math.max(0, Math.round(expense.amount * 100) - shared) / 100;
}
