import { describe, expect, it } from "vitest";
import { bedsLine, buildTrip, currentTripId, tripRoomGaps, tripRoomSummary } from "./trips";
import type { CalendarEvent, HotelRoom, User } from "../types";

const members = [
  { id: "1", name: "Marshmallow", discord_username: "marshxmallow.fluff", aliases: [] },
  { id: "2", name: "Sam", discord_username: "sam", aliases: [] },
] as unknown as User[];

const day = (id: string, date: string, participants: string[]) =>
  ({ id, event_name: "DoKomi 2027", date, multi_day_id: "trip", participants, has_con: true, is_hotel: true }) as unknown as CalendarEvent;

const room = (id: string, capacity: number | null, occupants: string[] = []) =>
  ({ id, event_id: "d1", room_number: null, capacity, occupants }) as unknown as HotelRoom;

// Marshmallow is on Friday as her Discord username and on Saturday under her name: one person, two stored names.
const trip = buildTrip([day("d1", "2027-07-09", ["marshxmallow.fluff", "Sam"]), day("d2", "2027-07-10", ["Marshmallow", "Sam"])], "trip")!;

describe("tripRoomSummary", () => {
  it("counts people, not the names they are signed up under", () => {
    expect(trip.participants).toHaveLength(3);
    expect(tripRoomSummary(trip, [], members).people).toBe(2);
  });

  it("has nobody assigned when the rooms are made but still empty, and adds up their beds", () => {
    const rooms = Array.from({ length: 12 }, (_, i) => room(`r${i}`, 2));
    expect(tripRoomSummary(trip, rooms, members)).toEqual({ rooms: 12, seats: 24, people: 2, assigned: 0 });
  });

  it("counts a person in a room once, under whichever of their names the room has", () => {
    const rooms = [room("a", 2, ["marshxmallow.fluff", "Sam"]), room("b", 2)];
    expect(tripRoomSummary(trip, rooms, members)).toMatchObject({ assigned: 2, people: 2 });
  });

  it("counts a person who is in two rooms (an old duplicate), also under two names, once", () => {
    const rooms = [room("a", 2, ["marshxmallow.fluff"]), room("b", 2, ["Marshmallow", "Sam"])];
    expect(tripRoomSummary(trip, rooms, members)).toMatchObject({ assigned: 2, people: 2 });
    expect(tripRoomSummary(trip, [room("a", 2, ["Sam"]), room("b", 2, ["Sam"])], members)).toMatchObject({ assigned: 1, people: 2 });
  });

  it("does not know the beds when a room has no capacity", () => {
    expect(tripRoomSummary(trip, [room("a", 2), room("b", null)], members).seats).toBeNull();
  });
});

describe("tripRoomGaps", () => {
  it("leaves out somebody who only comes over for one day", () => {
    const day = (id: string, date: string, participants: string[]) =>
      ({ id, multi_day_id: "t", event_name: "Con", date, participants, is_hotel: true }) as unknown as CalendarEvent;
    const weekend = buildTrip([day("a", "2027-05-15", ["Sam"]), day("b", "2027-05-16", ["Sam", "Bram"])], "t")!;
    expect(tripRoomGaps(weekend, [], [])).toEqual(["Sam"]);
  });
});

describe("currentTripId", () => {
  it("skips an earlier event you are not signed up for, unless it is under way", () => {
    const ev = (id: string, date: string, participants: string[]) => ({ id, event_name: id, date, participants }) as unknown as CalendarEvent;
    const events = [ev("borrel", "2999-01-09", ["Gavin"]), ev("con", "2999-05-15", ["Robin"])];
    expect(currentTripId(events, ["Robin"])).toBe("con");
    expect(currentTripId(events)).toBe("borrel");
  });
});

describe("bedsLine", () => {
  it("says how many beds are short", () => {
    expect(bedsLine(trip, [room("a", 1)], members)).toEqual({ text: "1 bed voor 2 slapers", short: 1 });
    expect(bedsLine(trip, [room("a", 2), room("b", 2)], members)).toEqual({ text: "4 bedden voor 2 slapers", short: 0 });
  });
  it("does not call it short while a room has no number of beds", () => {
    expect(bedsLine(trip, [room("a", 1), room("b", null)], members)).toEqual({ text: "1 bed voor 2 slapers, 1 kamer zonder aantal bedden", short: 0 });
  });
  it("is silent without rooms", () => expect(bedsLine(trip, [], members)).toBeNull());
});
