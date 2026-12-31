import { describe, expect, it } from "vitest";
import type { Ride } from "../types";
import { hasRideToJoin, planQuickRide } from "./quickRide";

const day = new Date(2027, 0, 5);
const at = (d: number, h: number) => new Date(2027, 0, d, h, 0);

describe("planQuickRide", () => {
  it("leaves for a con in the morning and for a concert in the afternoon", () => {
    expect(planQuickRide([day], at(2, 12))).toMatchObject({ departure: "2027-01-05T09:00", when: "di 5 jan, ochtend" });
    expect(planQuickRide([day], at(2, 12), true)).toMatchObject({ departure: "2027-01-05T16:00", when: "di 5 jan, middag" });
    expect(planQuickRide([day], at(4, 12), true).when).toBe("morgenmiddag");
  });

  it("does not send people home from a concert that has yet to begin", () => {
    expect(planQuickRide([day], at(5, 16)).direction).toBe("Outbound");
    expect(planQuickRide([day], at(5, 16), true).direction).toBe("Inbound");
    expect(planQuickRide([day], at(5, 23), true).direction).toBe("Outbound");
  });
});

describe("hasRideToJoin", () => {
  const ride = (driver: string, direction = "Inbound") => ({ driver, direction, departure_time: "2027-01-05 09:00:00" }) as Ride;
  const isMine = (name: string) => name === "Sam";

  it("wants a car of somebody else that has not left", () => {
    expect(hasRideToJoin([ride("Alex")], isMine, at(4, 12))).toBe(true);
    expect(hasRideToJoin([ride("Alex")], isMine, at(5, 11))).toBe(false);
    expect(hasRideToJoin([ride("Sam"), ride("Alex", "Restaurant")], isMine, at(4, 12))).toBe(false);
  });
});
