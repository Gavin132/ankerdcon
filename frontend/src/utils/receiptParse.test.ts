import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseReceipt } from "./receiptParse";

const TEXT = `RESTAURANT DE HAVEN
Kerkstraat 12, Lelystad
10-12-2026   19:42
2 x Cola              6,00
Pizza Margherita   € 12,50 B
Pasta pesto          14.00
Subtotaal            32,50
BTW 9%                2,68
TOTAAL            EUR 32,50
PIN                  32,50`;

describe("parseReceipt", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-20T12:00:00")); });
  afterEach(() => { vi.useRealTimers(); });

  it("takes a discount off the lines before it, however the till prints it", () => {
    expect(parseReceipt("Brood 2,50\nKaas 6,00\nBonus korting -2,00\nTotaal 6,50").lines).toEqual([{ label: "Brood", amount: 2.5 }, { label: "Kaas", amount: 4 }]);
    expect(parseReceipt("Brood 2,50\nKaas 1,00\nKorting 1,50-").lines).toEqual([{ label: "Brood", amount: 2 }]);
  });

  it("does not believe a date in the future or over a year ago", () => {
    expect(parseReceipt("10-12-2029").date).toBeUndefined();
    expect(parseReceipt("10-12-2020").date).toBeUndefined();
    expect(parseReceipt("20-12-2026").date).toBe("2026-12-20");
  });

  it("reads the lines, total, date and time, and leaves sums and payment out", () => {
    expect(parseReceipt(TEXT)).toEqual({
      lines: [
        { label: "Cola", amount: 3 },
        { label: "Cola", amount: 3 },
        { label: "Pizza Margherita", amount: 12.5 },
        { label: "Pasta pesto", amount: 14 },
      ],
      total: 32.5,
      shop: "Restaurant De Haven",
      date: "2026-12-10",
      time: "19:42",
    });
  });

  it("takes the shop from the top only, and not a greeting, a street or a dish", () => {
    expect(parseReceipt("Welkom bij\nAlbert Heijn\nBrood 2,50").shop).toBe("Albert Heijn");
    expect(parseReceipt("12-10-2026 1234567\nPizza 12,50").shop).toBeUndefined();
  });

  it("keeps a counted line whole when the price does not divide", () => {
    expect(parseReceipt("3 Bitterballen 10,00").lines).toEqual([{ label: "3x Bitterballen", amount: 10 }]);
  });

  it("finds nothing in text without prices, and ignores an impossible date", () => {
    expect(parseReceipt("31-02-2026")).toEqual({ lines: [], total: undefined, shop: undefined, date: undefined, time: undefined });
  });
});
