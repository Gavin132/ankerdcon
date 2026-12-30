// @vitest-environment jsdom
import { expect, it } from "vitest";
import { showMissing } from "./missingField";

it("says once under each empty field that it is missing, until something is typed", () => {
  const form = document.createElement("form");
  form.innerHTML = `<div><input aria-required="true" id="a"></div><div><input aria-required="true" value="x"></div>`;
  expect(showMissing(form)).toBe(true);
  expect(showMissing(form)).toBe(true);
  expect(form.querySelectorAll(".field-error")).toHaveLength(1);
  const a = form.querySelector<HTMLInputElement>("#a")!;
  a.value = "Pizza";
  a.dispatchEvent(new Event("input"));
  expect(form.querySelector(".field-error")).toBeNull();
  expect(showMissing(form)).toBe(false);
});
