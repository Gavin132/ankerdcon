import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTimeStore } from "../store/time.store";
import { openPoints, openPointsText } from "./openPoints";
import { tripProgram } from "./tripProgram";
import { tripTodos } from "./tripTodos";
import { buildTrip, type Trip } from "./trips";
import { needsAWay } from "./transportView";
import type { CalendarEvent, Expense, HotelRoom, Meal, Ride, TicketPoll, TransportAnswer, User } from "../types";

const PEOPLE = ["Gavin", "Sam", "Lou"];
const calendar = ["2027-01-16", "2027-01-17"].map((date, i) => ({
  id: `d${i + 1}`, event_name: "HMIA", date, multi_day_id: "t", is_hotel: true, has_con: true, participants: PEOPLE,
})) as unknown as CalendarEvent[];
const trip = buildTrip(calendar, "t") as Trip;
const users = PEOPLE.map((name) => ({ id: name, name, aliases: name === "Gavin" ? ["oldgavin"] : [] })) as unknown as User[];
const ride = (over: Partial<Ride>) =>
  ({ id: "r", driver: "Sam", passengers: ["Sam", "oldgavin"], direction: "Inbound", linked_event_id: "d1", departure_time: "2027-01-16T09:00", start_location: "Utrecht", ...over }) as Ride;
const meal = (over: Partial<Meal>) => ({ id: "m", meal_name: "Lunch", time: "2027-01-16 13:00", linked_event_id: "d1", participants: [], ...over }) as Meal;
const room = (occupants: string[]) => ({ id: "k", occupants }) as unknown as HotelRoom;
const base = { rides: [] as Ride[], meals: [] as Meal[], rooms: [] as HotelRoom[], users, answers: [] as TransportAnswer[], myNames: ["Gavin", "oldgavin"] };

beforeEach(() => useTimeStore.getState().setOverride(new Date("2027-01-02T12:00:00")));
afterEach(() => useTimeStore.getState().setOverride(null));

describe("tripTodos", () => {
  it("lists a ticket to pick, a missing ride and a missing room", () => {
    const poll = { status: "open", options: [], votes: [] } as unknown as TicketPoll;
    expect(tripTodos(trip, { ...base, rooms: [room(["Sam"])], poll }).map((t) => t.title)).toEqual(["Kies je ticket", "Je hebt nog geen rit heen en terug", "Je hebt nog geen kamer"]);
  });

  it("knows you under an old name, and is empty when it is all arranged or you are not going", () => {
    const rides = [ride({}), ride({ id: "r2", direction: "Outbound", linked_event_id: "d2" })];
    expect(tripTodos(trip, { ...base, rides, rooms: [room(["oldgavin"])] })).toEqual([]);
    expect(tripTodos(trip, { ...base, myNames: ["Iemand"] })).toEqual([]);
  });

  it("says so when you already asked for a lift", () => {
    const answers = [{ user_name: "Gavin", direction: "Outbound", answer: "lift" }] as TransportAnswer[];
    expect(tripTodos(trip, { ...base, rides: [ride({})], answers })[0]).toMatchObject({ title: "Je hebt nog geen rit terug", hint: "Je zoekt een lift. Wie rijdt, ziet dat." });
  });
});

describe("tripProgram", () => {
  const rides = [ride({}), ride({ id: "other", driver: "Lou", passengers: ["Lou"] }), ride({ id: "home", direction: "Outbound", linked_event_id: "d2", departure_time: "2027-01-17T17:00" })];
  const meals = [meal({}), meal({ id: "m2", time: "2027-01-17 10:30", linked_event_id: "d2" })];

  it("is your rides and every activity, by the clock and per day", () => {
    expect(tripProgram(trip, { rides, meals, myNames: base.myNames }).map((d) => [d.key, d.items.map((i) => i.id)])).toEqual([
      ["2027-01-16", ["r", "m"]], ["2027-01-17", ["m2", "home"]],
    ]);
  });

  it("during the event leaves out what is over and what Vandaag shows", () => {
    useTimeStore.getState().setOverride(new Date("2027-01-16T12:00:00"));
    const today = { rides: [], rideHome: rides[2], spots: [], room: undefined, meals: [], tomorrow: [] };
    expect(tripProgram(trip, { rides, meals, myNames: base.myNames, today }).flatMap((d) => d.items.map((i) => i.id))).toEqual(["m", "m2"]);
  });
});

describe("openPoints", () => {
  const ticket = {
    id: "e", description: "Tickets HMIA", paid_by: "Sam", amount: 60, currency: "EUR", linked_event_id: "d1",
    shares: [{ participant: "Sam", amount: 30, status: "confirmed" }, { participant: "oldgavin", amount: 30, status: "pending" }],
  } as unknown as Expense;
  const args = { ...base, expenses: [ticket], marks: [], rides: [ride({})], rooms: [room(["Sam", "Gavin"])] };

  it("says per person what is missing, by person and not by stored name", () => {
    expect(openPoints(trip, args).map((r) => [r.person.name, r.items, r.owes])).toEqual([
      ["Lou", ["ticket", "ride_there", "ride_back", "room"], 0],
      ["Gavin", ["ride_back", "payment"], 30],
      ["Sam", ["ride_back"], 0],
    ]);
  });

  it("asks for no ticket or room while there is none to be on", () => {
    const items = openPoints(trip, { ...args, expenses: [], rooms: [] }).flatMap((r) => r.items);
    expect(items).not.toContain("ticket");
    expect(items).not.toContain("room");
  });

  it("afterwards only money is left", () => {
    useTimeStore.getState().setOverride(new Date("2027-02-01T12:00:00"));
    expect(openPoints(trip, args).map((r) => [r.person.name, r.items])).toEqual([["Gavin", ["payment"]]]);
  });

  it("reads as a sentence", () => {
    expect(openPointsText(["ticket", "ride_there", "ride_back", "payment"])).toBe("Ticket, rit heen en terug, betaling");
    expect(openPointsText(["ride_back"])).toBe("Rit terug");
  });
});

describe("needsAWay", () => {
  const isMe = (n: string) => base.myNames.includes(n);
  it("asks on the travel day only, until you are in a car", () => {
    expect(needsAWay(trip, "d1", "Inbound", [], isMe)).toBe(true);
    expect(needsAWay(trip, "d2", "Inbound", [], isMe)).toBe(false);
    expect(needsAWay(trip, "d2", "Outbound", [], isMe)).toBe(true);
    expect(needsAWay(trip, "d1", "Inbound", [ride({})], isMe)).toBe(false);
    expect(needsAWay(trip, "d1", "Inbound", [], () => false)).toBe(false);
  });
});
