import { describe, expect, it } from "vitest";
import { looksLikeAddress } from "./maps";

describe("looksLikeAddress", () => {
  it("accepts a street with a number, or a postcode", () => {
    expect(looksLikeAddress("Ristorante Da Marco, Rue Haute 40, Brussel")).toBe(true);
    expect(looksLikeAddress("Brussels Expo, Place de Belgique, 1020 Brussel")).toBe(true);
    expect(looksLikeAddress("Jaarbeursplein 6, Utrecht")).toBe(true);
    expect(looksLikeAddress("3521 AL Utrecht")).toBe(true);
  });

  it("refuses a bare name that Google would search worldwide", () => {
    expect(looksLikeAddress("Hotellobby")).toBe(false);
    expect(looksLikeAddress("Ristorante Da Marco")).toBe(false);
    expect(looksLikeAddress("Escape Brussels")).toBe(false);
    expect(looksLikeAddress("")).toBe(false);
    expect(looksLikeAddress(null)).toBe(false);
  });
});
