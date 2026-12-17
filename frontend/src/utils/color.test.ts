import { describe, expect, it } from "vitest";
import { textOn } from "./color";

describe("textOn", () => {
  it("is ink on a light pick (amber) and white on a dark one", () => {
    expect(textOn("#e89b0c")).toBe("#0f1519");
    expect(textOn("#0078d4")).toBe("#ffffff");
    expect(textOn("#111111")).toBe("#ffffff");
  });

  it("gives nothing for something that is not a colour", () => {
    expect(textOn("linear-gradient(red, blue)")).toBe("");
  });
});
