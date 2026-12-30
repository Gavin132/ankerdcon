/**
 * An amount as people type or paste it ("85", "85,50", "€ 85", "1.250,00", "1.250"): 0 when empty, null when it is no
 * amount. A dot or comma before three digits separates thousands; before one or two it starts the cents.
 */
export function parsePrice(text: string): number | null {
  const clean = text.replace(/[€\s]/g, "");
  if (!clean) return 0;
  const [, whole, cents] = clean.match(/^(\d+|\d{1,3}(?:\.\d{3})+|\d{1,3}(?:,\d{3}){2,})(?:[.,](\d{1,2}|-))?$/) ?? [];
  if (!whole) return null;
  const n = Number(`${whole.replace(/[.,]/g, "")}.${cents && cents !== "-" ? cents : "0"}`);
  return Number.isFinite(n) ? n : null;
}

/** An amount as it goes in a field: "22,86", "15". */
export const priceText = (amount: number | null | undefined): string =>
  !amount ? "" : Number.isInteger(amount) ? String(amount) : amount.toFixed(2).replace(".", ",");

/** Under a field with something in it that is no amount. */
export const BAD_PRICE = "Vul een bedrag in, zoals 12,50.";
