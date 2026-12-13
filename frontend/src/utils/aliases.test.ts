import { describe, expect, it } from "vitest";
import { withTypedAlias } from "./aliases";

describe("withTypedAlias", () => {
  it("counts a name that is typed but not added yet", () => {
    expect(withTypedAlias([], " Sammie ")).toEqual(["Sammie"]);
    expect(withTypedAlias(["Sam"], "Sammie")).toEqual(["Sam", "Sammie"]);
  });

  it("adds nothing for an empty field, a name already there, or a full list", () => {
    expect(withTypedAlias(["Sam"], "  ")).toEqual(["Sam"]);
    expect(withTypedAlias(["Sam"], "sam")).toEqual(["Sam"]);
    const full = Array.from({ length: 10 }, (_, i) => `n${i}`);
    expect(withTypedAlias(full, "extra")).toEqual(full);
  });
});
