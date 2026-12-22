import { describe, expect, it } from "vitest";
import { ownEntries, sameWayCar, whoText } from "./signup";
import type { Ride } from "../types";

describe("ownEntries", () => {
  it("finds you under any name you go by", () => {
    expect(ownEntries(["Alex", "samdraws"], ["Sam", "samdraws"])).toEqual(["samdraws"]);
  });

  it("is empty when you are not on the list", () => {
    expect(ownEntries(["Alex"], ["Sam"])).toEqual([]);
  });
});

describe("whoText", () => {
  it("names one person and counts more", () => {
    expect(whoText(["Sam"])).toBe("Sam");
    expect(whoText(["Sam", "Alex"])).toBe("2 personen");
  });
});

describe("sameWayCar", () => {
  const car = (id: string, passengers: string[], extra: Partial<Ride> = {}) =>
    ({ id, driver: passengers[0], passengers, direction: "Inbound", linked_event_id: "d1", is_public_transport: false, ...extra }) as Ride;
  const wanted = car("bram", ["Bram"]);

  it("finds the car you already sit in, also under a former name", () => {
    expect(sameWayCar(wanted, [wanted, car("sam", ["Sam", "oude kim"])], ["Kim", "oude kim"])?.id).toBe("sam");
  });

  it("finds the car you drive yourself", () => {
    expect(sameWayCar(wanted, [wanted, car("kim", ["Kim"])], ["Kim"])?.id).toBe("kim");
  });

  it("leaves another day, the way back, a restaurant car and the train alone", () => {
    const others = [
      car("a", ["Sam", "Kim"], { linked_event_id: "d2" }),
      car("b", ["Sam", "Kim"], { direction: "Outbound" }),
      car("c", ["Sam", "Kim"], { is_public_transport: true }),
    ];
    expect(sameWayCar(wanted, others, ["Kim"])).toBeUndefined();
    expect(sameWayCar({ ...wanted, direction: "Restaurant" }, [car("d", ["Sam", "Kim"])], ["Kim"])).toBeUndefined();
  });
});
