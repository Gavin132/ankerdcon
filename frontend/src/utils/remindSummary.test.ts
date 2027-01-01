import { describe, expect, it } from "vitest";
import { remindSummary } from "./remindSummary";

const base = { sent: 0, unreachable: [], refused: [], problem: null };

describe("remindSummary", () => {
  it("says who has a message and who does not, and why", () => {
    const text = remindSummary({ ...base, sent: 1, unreachable: ["Kim"], refused: ["Lou"] });
    expect(text).toContain("1 persoon heeft een bericht");
    expect(text).toContain("aan: Kim");
    expect(text).toContain("niet door: Lou");
  });
  it("names the bot when that is the problem, not the people", () => {
    expect(remindSummary({ ...base, refused: ["Lou"], problem: "Er is geen bot." })).toBe("Er is geen bot.");
  });
});
