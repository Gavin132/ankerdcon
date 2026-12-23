import { getNow } from "../store/time.store";
import { format, parseISO, isValid } from "date-fns";
import { nl } from "date-fns/locale";
import { dayShort, monthShort } from "./multiDay";

export function formatDateTime(dateStr: string): string {
  try {
    const parsed = parseISO(dateStr.replace(" ", "T"));
    if (!isValid(parsed)) return dateStr;
    return `${dayLabel(parsed)}, ${format(parsed, "HH:mm")}`;
  } catch {
    return dateStr;
  }
}

export function formatDate(dateStr: string): string {
  try {
    // DD-MM-YYYY or D-M-YYYY (common Google Sheets date format)
    const dmyMatch = dateStr.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dmyMatch) {
      const d = new Date(+dmyMatch[3], +dmyMatch[2] - 1, +dmyMatch[1]);
      if (!isNaN(d.getTime())) return format(d, "d MMMM yyyy", { locale: nl });
    }
    // YYYY-MM-DD — parse as local midnight to avoid UTC offset shifting the date
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const d = new Date(dateStr + "T00:00:00");
      if (!isNaN(d.getTime())) return format(d, "d MMMM yyyy", { locale: nl });
    }
    const parsed = parseISO(dateStr);
    if (!isValid(parsed)) return dateStr;
    return format(parsed, "d MMMM yyyy", { locale: nl });
  } catch {
    return dateStr;
  }
}

export function formatTime(dateStr: string): string {
  try {
    const parsed = parseISO(dateStr.replace(" ", "T"));
    if (!isValid(parsed)) return dateStr;
    return format(parsed, "HH:mm");
  } catch {
    return dateStr;
  }
}

/** Money, always the Dutch way: "€ 37,50". */
export function formatAmount(amount: number, currency = "EUR"): string {
  // A cent-rounding leftover (-0.004) would print "€ -0,00".
  const shown = Math.abs(amount) < 0.005 ? 0 : amount;
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency,
  }).format(shown);
}

/** A date for a table or a list: "17 nov. 2026". `formatDate` is the long one ("17 november 2026"). */
export function formatDateShort(dateStr: string): string {
  try {
    const parsed = parseISO(dateStr.replace(" ", "T"));
    if (!isValid(parsed)) return dateStr;
    return format(parsed, "d MMM yyyy", { locale: nl });
  } catch {
    return dateStr;
  }
}

/** A day with its weekday, "zo 3 jan.", for a value the member picked themselves. */
export function formatDayShort(dateStr: string): string {
  const parsed = parseISO(dateStr);
  return isValid(parsed) ? dayLabel(parsed) : dateStr;
}

/**
 * "di 15 dec", the one way the app writes a day: the same two-letter weekday as the day
 * boxes and chips (date-fns' own short form is "din"), and the year only outside this year.
 */
export function dayLabel(d: Date): string {
  const year = d.getFullYear() === getNow().getFullYear() ? "" : ` ${d.getFullYear()}`;
  return `${dayShort(d)} ${d.getDate()} ${monthShort(d)}${year}`;
}

/** A date in a narrow row: "17 nov.", with the year only when it is another one than now. */
export function formatDateInList(dateStr: string): string {
  const year = `${getNow().getFullYear()}`;
  return formatDateShort(dateStr).replace(new RegExp(` ${year}$`), "");
}

/** A run of days for a list, the year once: "17 – 19 nov. 2026", "28 okt. – 2 nov. 2026", "17 nov. 2026". */
export function formatDateRangeShort(first: Date, last: Date): string {
  const f = (d: Date, pattern: string) => format(d, pattern, { locale: nl });
  if (first.getTime() === last.getTime()) return f(first, "d MMM yyyy");
  if (first.getFullYear() !== last.getFullYear()) return `${f(first, "d MMM yyyy")} – ${f(last, "d MMM yyyy")}`;
  if (first.getMonth() !== last.getMonth()) return `${f(first, "d MMM")} – ${f(last, "d MMM yyyy")}`;
  return `${f(first, "d")} – ${f(last, "d MMM yyyy")}`;
}

/** "Timo, Els en Noor" */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} en ${names[names.length - 1]}`;
}

/** A count with its noun in the right form: countOf(1, "rit", "ritten") is "1 rit", countOf(3, ...) is "3 ritten". */
export function countOf(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** A file size: "512 B", "48 KB", "3,2 MB", "1,25 GB". */
export function formatBytes(bytes: number): string {
  const nl1 = (n: number, digits: number) => n.toLocaleString("nl-NL", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${nl1(bytes / 1024, 0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${nl1(bytes / 1024 / 1024, 1)} MB`;
  return `${nl1(bytes / 1024 / 1024 / 1024, 2)} GB`;
}

/** A sale start as typed by an admin: a date ("2026-11-05") or a datetime-local value. */
function parseSaleStart(raw: string): { at: Date; hasTime: boolean } | null {
  const hasTime = /[T ]\d{1,2}:\d{2}/.test(raw);
  // A bare date is parsed as local midnight: new Date("2026-11-05") is UTC and showed "om 01:00".
  const at = hasTime ? new Date(raw.replace(" ", "T")) : parseISO(raw);
  return isNaN(at.getTime()) ? null : { at, hasTime };
}

/** "dinsdag 30 juni om 05:28", or "dinsdag 30 juni" when only a date was set. */
export function formatTicketSaleStart(raw: string): string {
  const sale = parseSaleStart(raw);
  if (!sale) return raw;
  return format(sale.at, sale.hasTime ? "EEEE d MMMM 'om' HH:mm" : "EEEE d MMMM", { locale: nl });
}

/** "verkoop start dinsdag 30 juni", or "verkoop is gestart" once that moment has passed. */
export function ticketSaleLine(raw: string): string {
  const sale = parseSaleStart(raw);
  if (sale && sale.at.getTime() <= getNow().getTime()) return "verkoop is gestart";
  return `verkoop start ${formatTicketSaleStart(raw)}`;
}

/** Google Maps search for a place, for a location chip. */
export function mapsUrl(place: string): string {
  return `https://maps.google.com/?q=${encodeURIComponent(place)}`;
}

/** A link's short name for a label: the address without "https://", "www." or the path ("https://www.dokomi.de/en/tickets" → "dokomi.de"). */
export function siteLabel(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

/** Capitals in the condensed display face suit a short name; a long one (over 20 characters) is slow to read that way
 * and gets cut, so it keeps its own case. Returns the Tailwind class for a title. */
export const titleCaseClass = (title: string): string => (title.length > 20 ? "normal-case" : "uppercase");
