/** Lower case, no accents, no punctuation: "Foto's" → "foto s". */
export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Words that say nothing about what somebody looks for ("wie rijdt er naar het hotel"). */
const FILLER = new Set(["de", "het", "een", "mijn", "jouw", "onze", "van", "naar", "in", "op", "bij", "met", "voor", "er", "is", "zijn", "wie", "wat", "waar", "welke", "the", "my"]);

/** What was typed, as the words that have to be found. Only filler words: then those. */
export function searchWords(query: string): string[] {
  const words = normalizeText(query).split(" ").filter(Boolean);
  const telling = words.filter((w) => !FILLER.has(w));
  return telling.length > 0 ? telling : words;
}

/** One letter wrong, missing, extra or swapped with its neighbour. */
function oneSlip(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const restA = a.slice(i);
  const restB = b.slice(i);
  return (
    restA.slice(1) === restB.slice(1) ||
    restA.slice(1) === restB ||
    restA === restB.slice(1) ||
    (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
  );
}

/** Whether `word` begins with `typed`, give or take one slip. Short words are left alone: too much looks like them. */
export function almostStartsWith(word: string, typed: string): boolean {
  if (typed.length < 4) return false;
  return [typed.length - 1, typed.length, typed.length + 1].some((n) => n <= word.length && oneSlip(word.slice(0, n), typed));
}

/**
 * Whether every word that was typed is in one of the fields, in any order: "hmia brussel" finds "HMIA 2026 Brussel".
 * `loose` also accepts one typing slip per word ("brussle"); `prefix` only looks at how words begin, for long texts
 * ("daan" is not in "gedaan").
 */
export function matchesText(words: string[], fields: (string | null | undefined)[], { loose = false, prefix = false }: { loose?: boolean; prefix?: boolean } = {}): boolean {
  if (words.length === 0) return false;
  const text = fields.filter(Boolean).map((f) => normalizeText(f!)).join(" ");
  const parts = text.split(" ");
  // "escaperoom" finds "Escape room".
  const glued = parts.join("");
  return words.every((w) =>
    (prefix || w.length < 3 ? parts.some((p) => p.startsWith(w)) : text.includes(w) || (w.length >= 6 && glued.includes(w))) || (loose && parts.some((p) => almostStartsWith(p, w))),
  );
}
