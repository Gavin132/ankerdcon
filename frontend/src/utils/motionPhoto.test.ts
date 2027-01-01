import { describe, expect, it } from "vitest";
import { motionStart } from "./motionPhoto";

const box = (brand: string) => [0, 0, 0, 24, ..."ftyp".split("").map((c) => c.charCodeAt(0)), ...brand.split("").map((c) => c.charCodeAt(0)), 0, 0, 0, 0];
const jpeg = [0xff, 0xd8, ...Array(40).fill(7), 0xff, 0xd9];

describe("motionStart", () => {
  it("finds the clip behind the picture", () => {
    expect(motionStart(new Uint8Array([...jpeg, ...box("mp42")]))).toBe(jpeg.length);
  });

  it("is nothing for an ordinary photo or for a HEIC picture itself", () => {
    expect(motionStart(new Uint8Array(jpeg))).toBe(-1);
    expect(motionStart(new Uint8Array([...box("heic"), ...jpeg]))).toBe(-1);
  });
});
