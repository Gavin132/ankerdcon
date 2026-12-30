import { describe, expect, it } from "vitest";
import type { HotelRoom, Ride } from "../types";
import { splitGroups } from "./splitGroups";
import type { Trip } from "./trips";

const trip = { id: "t", eventIds: ["d1"] } as unknown as Trip;
const ride = (over: Partial<Ride>) => ({ linked_event_id: "d1", direction: "Inbound", driver: "Sam", passengers: ["Sam", "oldgavin"], is_public_transport: false, ...over }) as Ride;
const current = (names: string[]) => [...new Set(names.map((n) => (n === "oldgavin" ? "Gavin" : n)))];
const labels = (rides: Ride[], rooms: HotelRoom[] = [], tripNames = ["Gavin", "Sam", "Alex"]) =>
  splitGroups({ me: "Gavin", myNames: ["Gavin", "oldgavin"], trip, tripNames, rides, rooms, resolve: current });

describe("splitGroups", () => {
  it("offers your car and room as current names, each person once", () => {
    const rooms = [{ occupants: ["Gavin", "Bram"] }] as unknown as HotelRoom[];
    expect(labels([ride({})], rooms)).toEqual([
      { label: "Alleen ik", names: ["Gavin"] },
      { label: "Mijn auto", names: ["Sam", "Gavin"] },
      { label: "Mijn kamer", names: ["Gavin", "Bram"] },
      { label: "Iedereen (3)", names: ["Gavin", "Sam", "Alex"] },
    ]);
  });

  it("leaves out a car of only you, a train, another event and a group that is there already", () => {
    expect(labels([ride({ driver: "Gavin", passengers: ["Gavin"] })]).map((g) => g.label)).toEqual(["Alleen ik", "Iedereen (3)"]);
    expect(labels([ride({ is_public_transport: true }), ride({ linked_event_id: "other" })]).map((g) => g.label)).toEqual(["Alleen ik", "Iedereen (3)"]);
    expect(labels([ride({})], [], ["Sam", "Gavin"]).map((g) => g.label)).toEqual(["Alleen ik", "Mijn auto"]);
  });
});
