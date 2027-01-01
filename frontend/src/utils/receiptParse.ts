import { getNow } from "../store/time.store";

/** Turns the recognised text of a receipt into its lines, total, date and time. A guess the payer checks. */
export interface ParsedReceipt {
  lines: { label: string; amount: number }[];
  total?: number;
  /** Whose receipt it is, off its first line: "Restaurant De Haven". */
  shop?: string;
  /** yyyy-mm-dd */
  date?: string;
  /** hh:mm */
  time?: string;
}

// A price at the end of a line: "12,50", "€ 1.234,50", "3.00 B" (a letter for the VAT rate), "12,-".
const PRICE_AT_END = /(?:€|eur)?\s*(-?\s?\d{1,3}(?:[.\s]\d{3})*[.,](?:\d{2}-?|[-–—]{1,2}))\s*(?:€|eur)?\s*[a-z*]?\s*$/i;
const TOTAL = /\b(totaal|total|te betalen)\b/i;
/** What is left to pay after a discount on the whole bill: that one counts, whatever "totaal" was printed above it. */
const TO_PAY = /\bte betalen\b/i;
// Sums, tax and how it was paid: not something anybody ate.
const NOT_AN_ITEM = /\b(sub\s*totaal|subtotal|totaal|total|btw|vat|incl|excl|pin|pinnen|contant|cash|wisselgeld|retour|betaald|betaling|bankpas|maestro|visa|mastercard|v-?pay|te betalen|afronding)\b/i;
const MAX_SPLIT = 20;
/** What an expense can hold (`receipt_items` in the backend). */
const MAX_LINES = 100;

/** "2,00-" is how many tills print a discount; "12,-" is a whole amount. */
const toAmount = (raw: string) => signed(raw.replace(/([.,])[-–—]{1,2}$/, "$100"));
const signed = (text: string) => (text.includes("-") ? -1 : 1) * Number(text.replace(/-/g, "").replace(/\s/g, "").replace(/[.,](?=\d{3}\b)/g, "").replace(",", "."));

function readDate(text: string): string | undefined {
  const match = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/);
  if (!match) return undefined;
  const [day, month] = [Number(match[1]), Number(match[2])];
  const year = Number(match[3].length === 2 ? `20${match[3]}` : match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return undefined;
  // Nobody has a receipt from the future, or hands one in after a year: then a number was misread.
  const age = (getNow().getTime() - date.getTime()) / 86_400_000;
  if (age < -1 || age > 366) return undefined;
  return date.toISOString().slice(0, 10);
}

// What is printed above the name of some shops.
const NOT_A_SHOP = /\b(welkom|kassabon|klantenbon|bon|factuur|rekening|receipt|datum|tafel|tel|www)\b/i;

/** The name on top of the receipt: the first line that reads as words. Only the top, or it would be a street or a dish. */
function readShop(rows: string[]): string | undefined {
  for (const raw of rows.map((r) => r.trim()).filter(Boolean).slice(0, 4)) {
    const letters = raw.match(/\p{L}/gu)?.length ?? 0;
    if (letters < 3 || letters < raw.replace(/\s/g, "").length * 0.7 || PRICE_AT_END.test(raw) || NOT_A_SHOP.test(raw)) continue;
    const name = raw.replace(/\s+/g, " ").slice(0, 60);
    return name === name.toUpperCase() ? name.toLowerCase().replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : name;
  }
  return undefined;
}

/** Takes `off` cents from the last of `lines`, and what is left of it from the one before. */
function takeOffLast(lines: ParsedReceipt["lines"], off: number) {
  for (let i = lines.length - 1; i >= 0 && off > 0; i--) {
    const cut = Math.min(off, Math.round(lines[i].amount * 100));
    lines[i].amount = (Math.round(lines[i].amount * 100) - cut) / 100;
    off -= cut;
  }
}

/** Takes `off` cents from every line in proportion, to the cent; what does not divide comes off the dearest lines. */
function spreadOff(lines: ParsedReceipt["lines"], off: number) {
  const cents = lines.map((l) => Math.round(l.amount * 100));
  const sum = cents.reduce((a, b) => a + b, 0);
  if (sum === 0) return;
  const wanted = Math.min(off, sum);
  const cuts = cents.map((c) => Math.floor((c * wanted) / sum));
  let rest = wanted - cuts.reduce((a, b) => a + b, 0);
  for (const i of cents.map((_, n) => n).sort((a, b) => cents[b] - cents[a])) if (rest > 0 && cuts[i] < cents[i]) { cuts[i] += 1; rest -= 1; }
  lines.forEach((l, i) => { l.amount = (cents[i] - cuts[i]) / 100; });
}

export function parseReceipt(text: string): ParsedReceipt {
  const split = readLines(text, true);
  // Twenty times "6 Bier" is more lines than an expense holds: then a count stays one line.
  const parsed = split.lines.length > MAX_LINES ? readLines(text, false) : split;
  return { ...parsed, lines: parsed.lines.slice(0, MAX_LINES) };
}

function readLines(text: string, splitCounts: boolean): ParsedReceipt {
  const lines: ParsedReceipt["lines"] = [];
  let total: number | undefined;
  let toPay: number | undefined;
  // A discount below the last item is on the whole bill; one with more items below it belongs to the item above it.
  let discount = 0;
  const sumOf = () => lines.reduce((s, l) => s + Math.round(l.amount * 100), 0);

  for (const raw of text.split("\n")) {
    const price = raw.match(PRICE_AT_END);
    if (!price) continue;
    const amount = toAmount(price[1]);
    const before = raw.slice(0, price.index).trim();
    if (amount > 0 && TOTAL.test(before) && !/sub/i.test(before)) {
      if (TO_PAY.test(before)) toPay = amount;
      total = Math.max(total ?? 0, amount);
    }
    if (NOT_AN_ITEM.test(before)) continue;
    if (amount < 0) {
      // Nobody's own line. Printed under a total that did not have it in yet, it comes off that too.
      const off = Math.round(-amount * 100);
      if (total !== undefined && Math.round(total * 100) === sumOf() - discount && off < Math.round(total * 100)) {
        total = (Math.round(total * 100) - off) / 100;
      }
      discount += off;
      continue;
    }

    // "2 x Cola" or "2 Cola 3,00 6,00": the count in front, a unit price perhaps behind the name.
    const counted = before.match(/^(\d{1,2})\s*[x×]?\s+(.*)$/i);
    const count = counted ? Number(counted[1]) : 1;
    const label = (counted ? counted[2] : before)
      .replace(/(?:€\s*)?\d+[.,]\d{2}\s*$/, "")
      .replace(/[^\p{L}\p{N})%]+$/u, "")
      .trim()
      .slice(0, 80);
    if (!/\p{L}{2}/u.test(label)) continue;

    takeOffLast(lines, discount);
    discount = 0;
    // One person per line, so three beers become three lines, when the price divides evenly.
    const cents = Math.round(amount * 100);
    if (splitCounts && count > 1 && count <= MAX_SPLIT && cents % count === 0) {
      for (let i = 0; i < count; i++) lines.push({ label, amount: cents / count / 100 });
    } else {
      lines.push({ label: count > 1 ? `${count}x ${label}`.slice(0, 80) : label, amount });
    }
  }

  spreadOff(lines, discount);
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].amount <= 0) lines.splice(i, 1);
  total = toPay ?? total;

  // No "totaal" line found (or read): the lines add up to it, near enough to start from.
  if (total === undefined && lines.length > 0) total = Math.round(lines.reduce((s, l) => s + Math.round(l.amount * 100), 0)) / 100;

  const time = text.match(/\b([01]\d|2[0-3]):([0-5]\d)(?::\d{2})?\b/);
  return { lines, total, shop: readShop(text.split("\n")), date: readDate(text), time: time ? `${time[1]}:${time[2]}` : undefined };
}
