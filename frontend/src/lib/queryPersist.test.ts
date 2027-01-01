import { describe, expect, it } from "vitest";
import { dropOldestQuery, serializeCache } from "./queryPersist";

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

describe("dropOldestQuery", () => {
  const make = (n: number) =>
    ({ buster: "x", timestamp: 1, clientState: { mutations: [], queries: Array.from({ length: n }, (_, i) => ({ queryKey: [i] })) } }) as never;

  it("saves the cache without its oldest query when it did not fit", () => {
    const next = dropOldestQuery(make(3));
    expect(next?.clientState.queries.map((q) => q.queryKey[0])).toEqual([1, 2]);
  });

  it("gives up once nothing is left to drop", () => {
    expect(dropOldestQuery(make(1))).toBeUndefined();
  });
});
