import { describe, expect, it } from "vitest";
import { fullLink, paymentLinkProblem } from "./paymentLink";

describe("payment link", () => {
  it("takes a link without https, the way it is typed", () => {
    expect(fullLink(" tikkie.me/pay/abc ")).toBe("https://tikkie.me/pay/abc");
    expect(paymentLinkProblem("tikkie.me/pay/abc")).toBeNull();
    expect(fullLink("")).toBe("");
  });

  it("still refuses another site or another kind of link", () => {
    expect(paymentLinkProblem("example.com/pay")).not.toBeNull();
    expect(paymentLinkProblem("javascript:alert(1)")).not.toBeNull();
  });
});
