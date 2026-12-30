import { describe, expect, it } from "vitest";
import { matchesText, searchWords } from "./textMatch";

const finds = (query: string, ...fields: string[]) => matchesText(searchWords(query), fields);
const findsLoosely = (query: string, ...fields: string[]) => matchesText(searchWords(query), fields, { loose: true });

describe("matchesText", () => {
  it("wants every word, in any order and any field", () => {
    expect(finds("hmia brussel", "HMIA 2026 Brussel")).toBe(true);
    expect(finds("brussel hotel", "Hotel", "HMIA 2026 Brussel")).toBe(true);
    expect(finds("hmia utrecht", "HMIA 2026 Brussel")).toBe(false);
  });

  it("skips filler words, accents and case", () => {
    expect(finds("wat is het adres", "Adres")).toBe(true);
    expect(finds("cafe", "Café de Zwaan")).toBe(true);
  });

  it("forgives one slip per word, only when asked to", () => {
    expect(finds("brussle", "Brussel")).toBe(false);
    for (const typo of ["brussle", "brusel", "brrussel", "brussek"]) expect(findsLoosely(typo, "Brussel")).toBe(true);
    expect(findsLoosely("anime nigth", "Anime Night: Live in Concert")).toBe(true);
    expect(findsLoosely("berlijn", "Brussel")).toBe(false);
  });

  it("does not guess at short words", () => {
    expect(findsLoosely("sax", "Sam")).toBe(false);
    expect(finds("sa", "Lisa")).toBe(false);
    expect(finds("sa", "Sam")).toBe(true);
  });

  it("can keep to the beginning of words", () => {
    expect(matchesText(["daan"], ["Dat is gedaan"])).toBe(true);
    expect(matchesText(["daan"], ["Dat is gedaan"], { prefix: true })).toBe(false);
  });

  it("finds nothing for nothing", () => expect(finds("  ", "Sam")).toBe(false));
});
