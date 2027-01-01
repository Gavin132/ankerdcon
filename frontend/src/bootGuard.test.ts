// @vitest-environment jsdom
/** public/boot-guard.js: what happens when a stylesheet of ours never arrives (a white page). */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const source = readFileSync("public/boot-guard.js", "utf-8");
const sheets = () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].map((l) => l.href);

beforeEach(() => {
  vi.useFakeTimers();
  sessionStorage.clear();
  document.head.innerHTML = `<link rel="stylesheet" href="${location.origin}/assets/index-abc.css">`;
  document.body.innerHTML = '<div id="root"><div data-boot></div></div>';
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it("asks for a missing stylesheet again, and takes it out before showing the message", () => {
  // Recovered a moment ago, so this goes straight to the message instead of starting over.
  sessionStorage.setItem("ankerd-boot-recovered", String(Date.now()));
  new Function(source)();

  vi.advanceTimersByTime(6000);
  expect(sheets()).toContain(`${location.origin}/assets/index-abc.css?retry=1`);

  vi.advanceTimersByTime(20000);
  expect(sheets()).toEqual([]);
  expect(document.querySelector('[role="alert"]')).not.toBeNull();
});
