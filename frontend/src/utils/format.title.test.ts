import { describe, expect, it } from "vitest";
import { titleCaseClass } from "./format";

describe("titleCaseClass", () => {
  it("keeps capitals for a short name", () => {
    expect(titleCaseClass("DoKomi 2027")).toBe("uppercase");
  });

  it("leaves a long name in its own case", () => {
    expect(titleCaseClass("Escape room: de verdwenen sleutel")).toBe("normal-case");
  });
});
