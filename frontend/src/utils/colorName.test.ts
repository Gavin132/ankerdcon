import { describe, expect, it } from "vitest";
import { colorName } from "./colorName";

describe("colorName", () => {
  it("names the car colours in Dutch", () => {
    expect(colorName("#111827")).toBe("zwart");
    expect(colorName("#6b7280")).toBe("grijs");
    expect(colorName("#f9fafb")).toBe("wit");
    expect(colorName("#dc2626")).toBe("rood");
    expect(colorName("#2563eb")).toBe("blauw");
    expect(colorName("#16a34a")).toBe("groen");
    expect(colorName("#92400e")).toBe("bruin");
  });

  it("says light or dark", () => {
    expect(colorName("#0c4a6e")).toBe("donkerblauw");
    expect(colorName("#fbcfe8")).toBe("lichtroze");
  });

  it("does not guess at something that is not a colour code", () => {
    expect(colorName("rgb(0,0,0)")).toBe("eigen kleur");
  });
});
