import { describe, expect, it } from "vitest";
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
