import { isOwnName } from "./people";

import type { Expense } from "../types";

/** A saved link that is not a proper address must not take the whole list down with it. */
function isTikkie(url: string): boolean {
  try {
    return new URL(url).hostname.endsWith("tikkie.me");
  } catch {
    return false;
  }
}

/**
 * What the signed-in member owes and is owed on the open (not yet confirmed) shares. An expense or share carries the
 * name it was made under, so "mine" is any of the member's own names (`myNames`), not just the current one.
 */
export function personalBalance(expenses: Expense[], myNames: string[]): { iOwe: number; othersOweMe: number } {
  let iOwe = 0;
  let othersOweMe = 0;
  for (const exp of expenses) {
    for (const share of exp.shares) {
      if (share.status === "confirmed") continue;
      if (isOwnName(myNames, share.participant)) iOwe += share.amount;
      else if (isOwnName(myNames, exp.paid_by)) othersOweMe += share.amount;
    }
  }
  return { iOwe, othersOweMe };
}

/** How long a Tikkie can be paid: an older one is not worth filling in again. */
const TIKKIE_DAYS = 14;

/** The payment link already on one of my bills that they still owe me on, newest first, so asking them for the money
 * does not need it pasted again. */
export function billLink(expenses: Expense[], myNames: string[], theirNames: string[], currency: string, now: Date): Expense | undefined {
  const made = (e: Expense) => new Date(e.created_at ?? e.date).getTime();
  return expenses
    .filter((e) =>
      e.payment_url
      && e.currency === currency
      && isOwnName(myNames, e.paid_by)
      && e.shares.some((s) => s.status !== "confirmed" && !s.settlement_id && isOwnName(theirNames, s.participant))
      && !(isTikkie(e.payment_url) && now.getTime() - made(e) > TIKKIE_DAYS * 86_400_000))
    .sort((a, b) => made(b) - made(a))[0];
}
