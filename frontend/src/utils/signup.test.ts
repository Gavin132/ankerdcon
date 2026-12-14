import { describe, expect, it } from "vitest";
import { ownEntries, whoText } from "./signup";

describe("ownEntries", () => {
  it("finds you under any name you go by", () => {
    expect(ownEntries(["Alex", "samdraws"], ["Sam", "samdraws"])).toEqual(["samdraws"]);
  });

  it("is empty when you are not on the list", () => {
    expect(ownEntries(["Alex"], ["Sam"])).toEqual([]);
  });
});

describe("whoText", () => {
  it("names one person and counts more", () => {
    expect(whoText(["Sam"])).toBe("Sam");
    expect(whoText(["Sam", "Alex"])).toBe("2 personen");
  });
});
