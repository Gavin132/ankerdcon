import { describe, expect, it } from "vitest";
import { changedFields } from "./eventPayload";

const event = { event_name: "HDCC", location: "Utrecht", parking_info: null, ticket_types: [{ title: "Dag", price: 20 }] };

describe("changedFields", () => {
  it("sends only what was changed, so another admin's change to the rest stays", () => {
    expect(changedFields(event, { ...event, parking_info: "P2" })).toEqual({ parking_info: "P2" });
  });
  it("sends a field that was cleared as null", () => {
    expect(changedFields(event, { ...event, location: null })).toEqual({ location: null });
  });
  it("compares ticket types by what is in them", () => {
    expect(changedFields(event, { ...event, ticket_types: [{ title: "Dag", price: 20 }] })).toEqual({});
    expect(changedFields(event, { ...event, ticket_types: [] })).toEqual({ ticket_types: [] });
  });
});
