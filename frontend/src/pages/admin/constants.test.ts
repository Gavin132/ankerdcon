import { describe, expect, it } from "vitest";
import { routes } from "../../config/routes";
import { ADMIN_SECTIONS, sectionOf } from "./constants";

/** Pages that are a tab of an event's page now; their old address goes there. */
const EVENT_TABS: string[] = [routes.admin.planning, routes.admin.tickets];

describe("Beheer", () => {
  it("leads to every admin page: from a section, or as a tab of an event", () => {
    const listed = ADMIN_SECTIONS.flatMap((s) => s.pages.map((p) => p.path as string));
    const all = Object.values(routes.admin).filter((r): r is typeof r & string => typeof r === "string" && r !== routes.admin.base);
    expect(all.filter((r) => !listed.includes(r) && !EVENT_TABS.includes(r))).toEqual([]);
    expect(new Set(listed).size).toBe(listed.length);
  });

  it("knows the section of a page, and that the start page has none", () => {
    expect(sectionOf(routes.admin.badges)?.label).toBe("Leden");
    expect(sectionOf(routes.admin.base)).toBeUndefined();
  });

  it("opens an event on a tab, with the kind of open point in the address", () => {
    expect(routes.admin.trip.view("a b")).toBe("/admin/trip/a%20b");
    expect(routes.admin.trip.view("t", "tickets")).toBe("/admin/trip/t?tab=tickets");
    expect(routes.admin.trip.view("t", "people", "ride")).toBe("/admin/trip/t?show=ride");
  });
});
