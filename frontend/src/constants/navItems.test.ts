import { describe, expect, it } from "vitest";
import { NAV_ITEMS, isNavItemActive } from "./index";

describe("tab bar on a detail page", () => {
  const active = (path: string) => NAV_ITEMS.filter((item) => isNavItemActive(item, path)).map((item) => item.id);

  it("lights up Event on a ride or an activity", () => {
    expect(active("/rides/r-1")).toEqual(["trip"]);
    expect(active("/meals/m-1")).toEqual(["trip"]);
  });

  it("lights up Crew on a profile", () => {
    expect(active("/profile/u-sam")).toEqual(["crew"]);
  });

  it("lights up nothing on settings", () => {
    expect(active("/settings")).toEqual([]);
  });
});
