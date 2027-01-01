import { describe, expect, it } from "vitest";
import type { CalendarEvent, HotelRoom, User } from "../types";
import { searchRooms, searchSections } from "./searchSections";
import { searchWords } from "./textMatch";
import { buildTrip } from "./trips";

const day = {
  id: "d1", event_name: "HMIA 2026 Brussel", date: "2099-01-19", is_hotel: true, has_con: true, participants: ["Gavin"], location: "Brussels Expo",
  hotel_location: "Hotel Ibis Atomium", parking_info: "Parkeer op P3", special_instructions: "Wapens in een tas. Samen reizen is goedkoper.",
} as unknown as CalendarEvent;
const trip = buildTrip([day], "d1")!;
const rooms = [
  { id: "r1", room_number: "214", occupants: ["Sam", "Alex"] },
  { id: "r2", room_number: "216", occupants: ["Gavin", "Bram"] },
] as unknown as HotelRoom[];
const ids = (query: string) => searchSections(searchWords(query), trip, { rooms, myNames: ["Gavin"] }).map((h) => h.id);

describe("searchSections", () => {
  it("finds the parts of an event by the words people type", () => {
    expect(ids("hotel")).toEqual(["hotel"]);
    expect(ids("mijn kamer")).toEqual(["hotel"]);
    expect(ids("ticket")).toEqual(["ticket"]);
    expect(ids("adres")).toEqual(["address"]);
    expect(ids("parkeren")).toEqual(["info"]);
    expect(ids("wapens")).toEqual(["info"]);
    expect(ids("eten")).toContain("activities");
  });

  it("answers in the result itself", () => {
    expect(searchSections(["kamer"], trip, { rooms, myNames: ["Gavin"] })[0].subtitle).toBe("Jij slaapt in kamer 216 · Hotel Ibis Atomium");
  });

  it("can be narrowed with the event, whose name alone is not a hit on every part", () => {
    expect(ids("hotel brussel")).toEqual(["hotel"]);
    expect(ids("hotel utrecht")).toEqual([]);
    expect(ids("brussel")).toEqual([]);
  });

  it("does not find a name inside the texts", () => expect(ids("sam")).toEqual([]));
});

describe("searchRooms", () => {
  const found = (query: string) => searchRooms(searchWords(query), rooms, [] as User[]).map((h) => h.room.id);
  it("finds a room by who sleeps there or its number", () => {
    expect(found("sam")).toEqual(["r1"]);
    expect(found("kamer 216")).toEqual(["r2"]);
    expect(found("kamer")).toEqual([]);
  });
});
