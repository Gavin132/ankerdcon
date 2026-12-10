import { describe, expect, it } from "vitest";
import { sharedPaymentLink } from "./SharedLinkSheet";

describe("sharedPaymentLink", () => {
  it("finds the link inside a shared sentence", () => {
    const p = new URLSearchParams({ share_text: "Betaal me via https://tikkie.me/pay/abc123 alvast bedankt" });
    expect(sharedPaymentLink(p)).toBe("https://tikkie.me/pay/abc123");
  });

  it("is null when nothing was shared", () => {
    expect(sharedPaymentLink(new URLSearchParams("trip=1"))).toBeNull();
  });
});
