import { describe, expect, it } from "vitest";
import { sharedPaymentDetails, sharedPaymentLink } from "./SharedLinkSheet";

const shared = (share_text: string) => sharedPaymentDetails(new URLSearchParams({ share_text }));

describe("sharedPaymentDetails", () => {
  it("reads the amount and the reason from what Tikkie shares", () => {
    const text = "Please could you pay me € 20.00 for 'test' at\nhttps://tikkie.me/pay/abc123\n\nThis link is valid until 28 December";
    expect(shared(text)).toEqual({ amount: 20, description: "test" });
  });

  it("reads Dutch amounts and reasons with an apostrophe", () => {
    expect(shared("Wil je me € 1.250,50 betalen voor 'Sam's taart'? https://tikkie.me/pay/abc123"))
      .toEqual({ amount: 1250.5, description: "Sam's taart" });
  });

  it("leaves out what is not there", () => {
    expect(shared("https://tikkie.me/pay/abc123")).toEqual({});
  });
});

describe("sharedPaymentLink", () => {
  it("finds the link inside a shared sentence", () => {
    const p = new URLSearchParams({ share_text: "Betaal me via https://tikkie.me/pay/abc123 alvast bedankt" });
    expect(sharedPaymentLink(p)).toBe("https://tikkie.me/pay/abc123");
  });

  it("is null when nothing was shared", () => {
    expect(sharedPaymentLink(new URLSearchParams("trip=1"))).toBeNull();
  });
});
