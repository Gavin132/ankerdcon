import { beforeEach, describe, expect, it } from "vitest";
import { readStored } from "./useStoredState";

const isNumber = (v: unknown): v is number => typeof v === "number";

describe("readStored", () => {
  beforeEach(() => {
    const data = new Map<string, string>();
    (globalThis as { sessionStorage?: unknown }).sessionStorage = {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  });

  it("gives the start value when nothing is saved", () => {
    expect(readStored("k", 3, isNumber)).toBe(3);
  });
  it("gives back what was saved", () => {
    sessionStorage.setItem("k", "7");
    expect(readStored("k", 3, isNumber)).toBe(7);
  });
  it("ignores a saved value of the wrong kind or text that is not JSON", () => {
    sessionStorage.setItem("k", '"x"');
    expect(readStored("k", 3, isNumber)).toBe(3);
    sessionStorage.setItem("k", "{oops");
    expect(readStored("k", 3, isNumber)).toBe(3);
  });
});
