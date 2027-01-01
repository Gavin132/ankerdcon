import type { CreateExpenseShareInput } from "../types";

/** The smallest amount there is, in hundredths: a cent, but a whole yen. */
const smallest = (currency: string) => (currency === "JPY" ? 100 : 1);

/**
 * A bill in equal shares that add up to it exactly. What does not divide goes to the payer first, one cent (or yen) each,
 * so everyone else pays the even amount.
 */
export function equalShares(total: number, people: string[], payer: string | undefined, currency: string): CreateExpenseShareInput[] {
  if (people.length === 0) return [];
  const unit = smallest(currency);
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / unit / people.length) * unit;
  let extra = cents - base * people.length;
  const order = [...people].sort((a, b) => Number(b === payer) - Number(a === payer));
  const amountOf = new Map(order.map((p) => {
    const more = Math.min(unit, extra);
    extra -= more;
    return [p, base + more];
  }));
  return people.map((participant) => ({ participant, amount: amountOf.get(participant)! / 100 }));
}
