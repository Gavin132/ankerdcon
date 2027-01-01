import { describe, expect, it } from "vitest";
import { visibleMeetings } from "./meetings";
import type { Meeting } from "../types";

const at = (meet_at: string): Meeting => ({ id: meet_at, trip_id: "t", meet_at, place: "Hal 3", created_by: "Sam", answers: [] });

describe("visibleMeetings", () => {
  it("shows today's, soonest first, until half an hour after its time", () => {
    const list = [at("2027-01-03 18:00"), at("2027-01-04 09:00"), at("2027-01-03 14:29"), at("2027-01-03 14:30"), at("2027-01-02 23:00")];
    expect(visibleMeetings(list, new Date("2027-01-03T15:00:00")).map((m) => m.meet_at)).toEqual([
      "2027-01-03 14:30",
      "2027-01-03 18:00",
    ]);
  });

  it("shows one set for after midnight already in the evening", () => {
    const list = [at("2027-01-04 01:00"), at("2027-01-04 09:00")];
    expect(visibleMeetings(list, new Date("2027-01-03T23:00:00")).map((m) => m.meet_at)).toEqual(["2027-01-04 01:00"]);
  });
});
