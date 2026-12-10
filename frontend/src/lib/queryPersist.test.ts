import { describe, expect, it } from "vitest";
import { serializeCache } from "./queryPersist";

describe("serializeCache", () => {
  it("keeps data whose last refresh failed, as data", () => {
    const client = {
      buster: "x",
      timestamp: 1,
      clientState: {
        mutations: [],
        queries: [{ queryKey: ["currentUser"], queryHash: "me", state: { status: "error", error: {}, data: { name: "Sam" } } }],
      },
    };
    const state = JSON.parse(serializeCache(client as never)).clientState.queries[0].state;
    expect(state).toMatchObject({ status: "success", error: null, data: { name: "Sam" } });
  });
});
