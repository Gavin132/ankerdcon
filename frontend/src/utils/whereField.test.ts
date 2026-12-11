import { describe, expect, it } from "vitest";
import { splitWhere } from "./whereField";

describe("splitWhere", () => {
  it("keeps a name or address as the location", () => {
    expect(splitWhere("  Luigi's, Dam 1 ")).toEqual({ location: "Luigi's, Dam 1" });
  });
  it("takes a pasted link as the Maps link", () => {
    expect(splitWhere("https://maps.app.goo.gl/abc")).toEqual({ maps_url: "https://maps.app.goo.gl/abc" });
  });
  it("is empty for nothing", () => {
    expect(splitWhere("  ")).toEqual({});
  });
});
