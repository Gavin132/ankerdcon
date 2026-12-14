import { describe, expect, it } from "vitest";
import { tripGaps, type Trip } from "./trips";
import type { Ride } from "../types";

const day = (id: string, date: string, participants: string[]) =>
  ({ ev: { id, participants }, date: new Date(`${date}T12:00:00`) });
const make = (isHotel: boolean) =>
  ({ isHotel, days: [day("a", "2027-03-20", ["Sam"]), day("b", "2027-03-21", ["Sam"])], participants: ["Sam"], eventIds: ["a", "b"] }) as unknown as Trip;
const ride = (dayId: string, direction: "Inbound" | "Outbound") =>
  ({ id: `${dayId}-${direction}`, linked_event_id: dayId, direction, driver: "Sam", passengers: ["Sam"] }) as unknown as Ride;

describe("tripGaps", () => {
  const firstThereLastBack = [ride("a", "Inbound"), ride("b", "Outbound")];

  it("with a hotel, a ride there on the first day and back on the last is enough", () => {
    expect(tripGaps(make(true), firstThereLastBack, []).transport).toEqual([]);
  });

  it("without a hotel, every day needs a ride there and back", () => {
    expect(tripGaps(make(false), firstThereLastBack, []).transport).toEqual([{ name: "Sam", items: ["Heen", "Terug"], dayIds: ["b", "a"] }]);
  });
});
