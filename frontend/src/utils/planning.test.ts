import { describe, expect, it } from "vitest";
import { planDay, stayNote } from "./planning";
import type { Trip } from "./trips";
import type { Ride, User } from "../types";

const day = (id: string, date: string, participants: string[]) =>
  ({ ev: { id, participants } as never, date: new Date(`${date}T12:00:00`) });
const trip = {
  days: [day("d1", "2027-06-11", ["Sam", "Kim", "Lou"]), day("d2", "2027-06-12", ["Sam", "Kim", "Max"]), day("d3", "2027-06-13", ["Sam", "Max"])],
  participants: ["Sam", "Kim", "Lou", "Max"],
} as unknown as Trip;
const car = (id: string, dayId: string, direction: "Inbound" | "Outbound", driver: string, seats: number, passengers = [driver]) =>
  ({ id, linked_event_id: dayId, direction, vehicle_type: "Car", driver, total_seats: seats, passengers } as unknown as Ride);
const users = [] as User[];

describe("planDay", () => {
  it("counts the people who arrive that day, and the seats in the cars of that day", () => {
    const rides = [car("a", "d1", "Inbound", "Sam", 4), car("b", "d2", "Inbound", "Max", 3)];
    const first = planDay(trip, rides, users, 0, "Inbound");
    expect(first.travellers.map((p) => p.name)).toEqual(["Sam", "Kim", "Lou"]);
    expect(first.seats).toBe(4);
    expect(first.withoutSeat.map((p) => p.name)).toEqual(["Kim", "Lou"]);
    expect(first.spare).toBe(1);
    // Max comes a day late: he is Saturday's problem, not Friday's.
    expect(planDay(trip, rides, users, 1, "Inbound").travellers.map((p) => p.name)).toEqual(["Max"]);
  });

  it("puts somebody who goes home early on the earlier day", () => {
    // Lou is only there on Friday, so Friday is the day he goes home.
    expect(planDay(trip, [], users, 0, "Outbound").travellers.map((p) => p.name)).toEqual(["Lou"]);
    expect(planDay(trip, [], users, 2, "Outbound").travellers.map((p) => p.name)).toEqual(["Sam", "Max"]);
  });

  it("does not count a passenger twice or a seat in a train", () => {
    const rides = [car("a", "d1", "Inbound", "Sam", 3, ["Sam", "Kim"]), { ...car("t", "d1", "Inbound", "Lou", 40), vehicle_type: "Public Transport" } as Ride];
    const plan = planDay(trip, rides, users, 0, "Inbound");
    expect(plan.seats).toBe(3);
    expect(plan.withoutSeat.map((p) => p.name)).toEqual(["Lou"]);
  });
});

describe("stayNote", () => {
  it("tells who comes late or leaves early, and nothing about people there all trip", () => {
    const [sam, , lou, max] = ["Sam", "Kim", "Lou", "Max"].map((name) => ({ name, names: [name], identities: new Set([name.toLowerCase()]) }));
    expect(stayNote(trip, sam)).toBeNull();
    expect(stayNote(trip, lou)).toBe("Alleen vrijdag");
    expect(stayNote(trip, max)).toMatch(/^Komt pas zaterdag/);
    // One day only reads as that, not as both late and early.
    const lone = { name: "Joe", names: ["Joe"], identities: new Set(["joe"]) };
    expect(stayNote({ ...trip, participants: ["Joe"], days: [day("d1", "2027-06-11", []), day("d2", "2027-06-12", ["Joe"]), day("d3", "2027-06-13", [])] } as unknown as Trip, lone)).toBe("Alleen zaterdag");
  });
});
