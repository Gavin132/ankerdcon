// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { associateLabels } from "./autoLabel";

describe("associateLabels", () => {
  it("pairs a label with the field after it in the same block", () => {
    document.body.innerHTML = '<div><label id="l">Naam</label><input id="" /></div>';
    associateLabels();
    const label = document.getElementById("l") as HTMLLabelElement;
    const input = document.querySelector("input") as HTMLInputElement;
    expect(label.htmlFor).toBeTruthy();
    expect(input.id).toBe(label.htmlFor);
  });

  it("keeps an id the field already has", () => {
    document.body.innerHTML = '<div><label id="l">Naam</label><textarea id="mine"></textarea></div>';
    associateLabels();
    expect((document.getElementById("l") as HTMLLabelElement).htmlFor).toBe("mine");
  });

  it("leaves labels alone that wrap their field, already have a target, or whose field has its own name", () => {
    document.body.innerHTML =
      '<label id="a">A <input /></label><div><label id="b" for="x">B</label><input id="x" /></div><div><label id="c">C</label><input aria-label="eigen" /></div>';
    associateLabels();
    expect((document.getElementById("a") as HTMLLabelElement).htmlFor).toBe("");
    expect((document.getElementById("b") as HTMLLabelElement).htmlFor).toBe("x");
    expect((document.getElementById("c") as HTMLLabelElement).htmlFor).toBe("");
  });

  it("does not take a field from a label that is already paired with it", () => {
    document.body.innerHTML = '<div><label id="p" for="f">P</label><label id="q">Q</label><input id="f" /></div>';
    associateLabels();
    expect((document.getElementById("q") as HTMLLabelElement).htmlFor).toBe("");
  });

  it("names a field that only has a placeholder after it", () => {
    document.body.innerHTML = '<div><input placeholder="Zoek op naam…" /></div>';
    associateLabels();
    expect(document.querySelector("input")?.getAttribute("aria-label")).toBe("Zoek op naam");
  });
});
