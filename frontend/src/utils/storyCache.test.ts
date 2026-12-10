import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { QUERY_KEYS } from "../constants";
import { removeStoryPhoto } from "./storyCache";

describe("removeStoryPhoto", () => {
  it("removes the photo from the lists and leaves the seen mark alone", () => {
    const qc = new QueryClient();
    qc.setQueryData(QUERY_KEYS.storyDay("d"), [{ id: "a" }, { id: "b" }]);
    qc.setQueryData(QUERY_KEYS.storySeen("d"), { event_day_id: "d", last_seen_seq: 2 });

    const previous = removeStoryPhoto(qc, "d", "a");

    expect(qc.getQueryData(QUERY_KEYS.storyDay("d"))).toEqual([{ id: "b" }]);
    expect(qc.getQueryData(QUERY_KEYS.storySeen("d"))).toEqual({ event_day_id: "d", last_seen_seq: 2 });
    expect(previous).toHaveLength(1);
  });
});
