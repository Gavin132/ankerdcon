import { describe, expect, it } from "vitest";
import { readSwipe, swipeLeaves } from "./swipeBack";

describe("readSwipe", () => {
  it("waits, and leaves scrolling and swiping to the left alone", () => {
    expect(readSwipe(6, 4)).toBeNull();
    expect(readSwipe(30, 5)).toBe("back");
    expect(readSwipe(30, 25)).toBe("other");
    expect(readSwipe(2, -40)).toBe("other");
    expect(readSwipe(-30, 0)).toBe("other");
  });
});

describe("swipeLeaves", () => {
  it("goes on distance or on speed, and not when the finger comes back", () => {
    expect(swipeLeaves(0.5, 0)).toBe(true);
    expect(swipeLeaves(0.2, 0)).toBe(false);
    expect(swipeLeaves(0.1, 0.8)).toBe(true);
    expect(swipeLeaves(0.6, -0.5)).toBe(false);
  });
});
