import { describe, expect, it } from "vitest";
import { formatAmount } from "./format";

describe("formatAmount", () => {
  it("never prints a minus sign in front of zero", () => {
    expect(formatAmount(-0)).not.toContain("-");
    expect(formatAmount(-0.004)).not.toContain("-");
    expect(formatAmount(0.004)).toBe(formatAmount(0));
  });

  it("keeps a real negative amount", () => {
    expect(formatAmount(-6)).toContain("-");
  });
});
