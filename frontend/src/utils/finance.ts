import { isOwnName } from "./people";

import type { Expense, SettleUpOverview } from "../types";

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

export interface AmountLine {
  expense: Expense;
  /** What this expense adds to what you owe them; negative when it is they who owe you. */
  amount: number;
}

/**
 * The expenses behind one amount between you and somebody else: the open shares of an amount nobody started paying yet,
 * or the ones in a payment (`settlementId`). Mirrors `pair_balances` in the backend, which works out the amount itself.
 */
export function amountLines(expenses: Expense[], myNames: string[], theirNames: string[], currency: string, settlementId?: string): AmountLine[] {
  return expenses
    .filter((e) => (e.currency || "EUR") === currency)
    .flatMap((expense) => {
      const amount = expense.shares
        .filter((s) => (settlementId ? s.settlement_id === settlementId : s.status !== "confirmed" && !s.settlement_id))
        .reduce((sum, s) => {
          if (isOwnName(myNames, s.participant) && isOwnName(theirNames, expense.paid_by)) return sum + s.amount;
          if (isOwnName(theirNames, s.participant) && isOwnName(myNames, expense.paid_by)) return sum - s.amount;
          return sum;
        }, 0);
      return Math.abs(amount) >= 0.005 ? [{ expense, amount }] : [];
    })
    .sort((a, b) => b.expense.date.localeCompare(a.expense.date));
}

/**
 * What you still have to pay and still get, per person after what you owe each other cancels out: the same amounts as
 * the rows of Afrekenen. What you said you paid no longer counts as to pay. Null while unknown or with other currencies.
 */
export function settleTotals(overview: SettleUpOverview | undefined, meId: string | undefined): { pay: number; get: number; payTo: string[]; getFrom: string[] } | null {
  if (!overview || !meId) return null;
  const open = overview.settlements.filter((s) => s.status !== "confirmed");
  if ([...overview.items, ...open].some((x) => x.currency !== "EUR")) return null;
  let pay = 0;
  let get = 0;
  const payTo = new Set<string>();
  const getFrom = new Set<string>();
  for (const i of overview.items) {
    if (i.direction === "i_owe") {
      pay += i.amount;
      payTo.add(i.counterparty);
    } else if (i.direction === "owes_me") {
      get += i.amount;
      getFrom.add(i.counterparty);
    }
  }
  for (const s of open) {
    if (s.to_user_id === meId) {
      get += s.amount;
      getFrom.add(s.from_user);
    } else if (s.status === "requested") {
      pay += s.amount;
      payTo.add(s.to_user);
    }
  }
  return { pay, get, payTo: [...payTo], getFrom: [...getFrom] };
}
