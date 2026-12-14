import { describe, expect, it } from "vitest";
import { planDay, stayNote } from "./planning";
import type { Trip } from "./trips";
import type { Ride, User } from "../types";

const day = (id: string, date: string, participants: string[]) =>
  ({ ev: { id, participants } as never, date: new Date(`${date}T12:00:00`) });
const trip = {
  isHotel: true,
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

describe("cars that come and go", () => {
  // Registering a car puts it on the first and the last day, whoever the driver is.
  const rides = [
    car("s1", "d1", "Inbound", "Sam", 4), car("s3", "d3", "Outbound", "Sam", 4),
    car("l1", "d1", "Inbound", "Lou", 5), car("l3", "d3", "Outbound", "Lou", 5),
    car("m1", "d1", "Inbound", "Max", 3), car("m3", "d3", "Outbound", "Max", 3),
  ];

  it("takes a car away from the day after its driver goes home", () => {
    const at = (i: number) => planDay(trip, rides, users, i, "Outbound");
    // Lou is only there on the first day, Max only from the second.
    expect([at(0).there, at(0).leaving]).toEqual([2, 1]);
    expect([at(1).there, at(1).leaving]).toEqual([2, 0]);
    expect([at(2).there, at(2).leaving]).toEqual([2, 2]);
  });

  it("moves a ride to the day its driver really travels", () => {
    expect(planDay(trip, rides, users, 0, "Outbound").cars.map((r) => r.id)).toEqual(["l3"]);
    expect(planDay(trip, rides, users, 0, "Outbound").seats).toBe(5);
    expect(planDay(trip, rides, users, 1, "Inbound").cars.map((r) => r.id)).toEqual(["m1"]);
    expect(planDay(trip, rides, users, 2, "Outbound").cars.map((r) => r.id)).toEqual(["s3", "m3"]);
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

describe("planDay without a hotel", () => {
  it("counts everybody who is there that day, both ways", () => {
    const daily = { ...trip, isHotel: false } as Trip;
    expect(planDay(daily, [], users, 1, "Inbound").travellers.map((p) => p.name)).toEqual(["Sam", "Kim", "Max"]);
    expect(planDay(daily, [], users, 1, "Outbound").travellers.map((p) => p.name)).toEqual(["Sam", "Kim", "Max"]);
  });
});
