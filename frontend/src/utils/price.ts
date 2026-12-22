/** The amount typed in a price field ("85", "85,50", "€ 85"): 0 when empty, null when it is no amount. */
export function parsePrice(text: string): number | null {
  const clean = text.replace(/[€\s]/g, "").replace(",", ".");
  if (!clean) return 0;
  return /^\d+(\.\d{1,2})?$/.test(clean) ? Number(clean) : null;
}
