/* eslint-disable @typescript-eslint/no-explicit-any -- fake worker globals */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The two plain scripts that decide whether the app can start at all, run here against stand-ins for the browser.
const workerSource = readFileSync(new URL("../sw/service-worker.js", import.meta.url), "utf8");
const bootGuardSource = readFileSync(new URL("../public/boot-guard.js", import.meta.url), "utf8");
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function loadWorker(cached: Record<string, string>) {
  const handlers: Record<string, (event: any) => void> = {};
  const added: string[] = [];
  const cache = {
    add: async (url: string) => void added.push(url),
    match: async (request: { url: string } | string) => cached[typeof request === "string" ? request : new URL(request.url).pathname],
    put: async () => {},
  };
  const self = {
    addEventListener: (type: string, handler: (event: any) => void) => (handlers[type] = handler),
    skipWaiting: () => {},
    location: { origin: "https://app.test" },
  };
  // A network that never answers: what a phone just woken up often has.
  new Function("self", "caches", "fetch", workerSource)(self, { open: async () => cache }, () => new Promise(() => {}));
  return { handlers, added };
}

describe("the service worker", () => {
  // index.html's blocking scripts hold the page white until they arrive.
  const blocking = [...indexHtml.matchAll(/<script src="(\/[^"]+)"><\/script>/g)].map((m) => m[1]);

  it("keeps a copy of every script the page waits for", async () => {
    expect(blocking).toContain("/boot-guard.js");
    const { handlers, added } = loadWorker({});
    let installed: Promise<unknown> = Promise.resolve();
    handlers.install({ waitUntil: (p: Promise<unknown>) => (installed = p) });
    await installed;
    for (const url of blocking) expect(added).toContain(url);
  });

  it("answers for them from that copy without waiting for the network", async () => {
    for (const url of blocking) {
      const { handlers } = loadWorker({ [url]: "saved copy" });
      let answer: Promise<unknown> | undefined;
      handlers.fetch({ request: { method: "GET", mode: "no-cors", url: `https://app.test${url}` }, respondWith: (p: Promise<unknown>) => (answer = p) });
      await expect(answer).resolves.toBe("saved copy");
    }
  });
});

describe("the boot guard, when the app does not start", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Runs the guard on a page that stays empty; `status` is what the server answers (0: nothing at all). */
  function run(status: number) {
    const unregister = vi.fn(async () => true);
    const deleteCache = vi.fn(async () => true);
    const reload = vi.fn();
    const shown: unknown[] = [];
    const element = () => ({
      style: {},
      innerHTML: "",
      setAttribute: () => {},
      appendChild: () => {},
      getElementsByTagName: () => [{ appendChild: () => {} }],
    });
    const window = {
      addEventListener: () => {},
      Promise,
      caches: { keys: async () => ["ankerd-shell-x"], delete: deleteCache },
      location: { reload },
      innerWidth: 390,
      innerHeight: 844,
    };
    const document = {
      getElementById: () => ({ childNodes: [] }),
      querySelectorAll: () => [],
      createElement: element,
      createTextNode: () => ({}),
      body: { appendChild: (box: unknown) => shown.push(box) },
    };
    class Request {
      readyState = 0;
      status = 0;
      timeout = 0;
      onreadystatechange: () => void = () => {};
      open() {}
      send() {
        setTimeout(() => {
          this.readyState = 4;
          this.status = status;
          this.onreadystatechange();
        }, this.timeout);
      }
    }
    const navigator = { userAgent: "test", serviceWorker: { getRegistrations: async () => [{ unregister }] } };
    const storage = new Map<string, string>();
    const sessionStorage = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v) };
    new Function("window", "document", "navigator", "sessionStorage", "XMLHttpRequest", bootGuardSource)(window, document, navigator, sessionStorage, Request);
    return { unregister, deleteCache, reload, shown };
  }

  it("starts over without the saved copy when the server answers", async () => {
    const page = run(200);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(page.unregister).toHaveBeenCalled();
    expect(page.deleteCache).toHaveBeenCalled();
    expect(page.reload).toHaveBeenCalled();
  });

  it("keeps the saved copy and says so when the server does not answer", async () => {
    const page = run(0);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(page.unregister).not.toHaveBeenCalled();
    expect(page.deleteCache).not.toHaveBeenCalled();
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.shown).toHaveLength(1);
  });
});
