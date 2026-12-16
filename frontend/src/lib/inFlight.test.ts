import { describe, expect, it, vi } from "vitest";
import { shareWhileInFlight } from "./inFlight";

describe("shareWhileInFlight", () => {
  it("sends identical calls once while the first is running", async () => {
    let finish: (v: string) => void = () => {};
    const call = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    const a = shareWhileInFlight("claim", { id: 1 }, call);
    const b = shareWhileInFlight("claim", { id: 1 }, call);
    const c = shareWhileInFlight("claim", { id: 1 }, call);
    finish("ok");
    expect(await Promise.all([a, b, c])).toEqual(["ok", "ok", "ok"]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("lets a different call, or the same one afterwards, through", async () => {
    const call = vi.fn(async () => "x");
    await shareWhileInFlight("claim", { id: 1 }, call);
    await shareWhileInFlight("claim", { id: 1 }, call);
    await shareWhileInFlight("claim", { id: 2 }, call);
    expect(call).toHaveBeenCalledTimes(3);
  });

  it("forgets a call that failed, so the next tap tries again", async () => {
    await expect(shareWhileInFlight("claim", {}, () => Promise.reject(new Error("no")))).rejects.toThrow();
    const call = vi.fn(async () => "yes");
    expect(await shareWhileInFlight("claim", {}, call)).toBe("yes");
  });
});
