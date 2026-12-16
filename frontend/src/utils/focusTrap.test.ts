// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { trapTab } from "./focusTrap";

function dialog() {
  document.body.innerHTML = '<div id="d" tabindex="-1"><button id="a">a</button><button id="b">b</button></div><button id="out">out</button>';
  const items = ["a", "b"].map((id) => document.getElementById(id) as HTMLElement);
  // jsdom has no layout, so every element would look hidden to the offsetParent check
  items.forEach((el) => Object.defineProperty(el, "offsetParent", { value: document.body }));
  return { root: document.getElementById("d") as HTMLElement, a: items[0], b: items[1] };
}

const tab = (shift = false) => new KeyboardEvent("keydown", { key: "Tab", shiftKey: shift, cancelable: true });

describe("trapTab", () => {
  it("wraps from the last control to the first", () => {
    const { root, a, b } = dialog();
    b.focus();
    const e = tab();
    trapTab(e, root);
    expect(e.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(a);
  });

  it("wraps from the first control back to the last on Shift+Tab", () => {
    const { root, a, b } = dialog();
    a.focus();
    trapTab(tab(true), root);
    expect(document.activeElement).toBe(b);
  });

  it("pulls focus back in when it was outside the dialog", () => {
    const { root, a } = dialog();
    document.getElementById("out")?.focus();
    trapTab(tab(), root);
    expect(document.activeElement).toBe(a);
  });

  it("leaves a Tab inside the dialog alone", () => {
    const { root, a } = dialog();
    a.focus();
    const e = tab();
    trapTab(e, root);
    expect(e.defaultPrevented).toBe(false);
  });
});
