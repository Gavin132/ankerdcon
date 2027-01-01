import { useEffect } from "react";

/** Keeps the screen on while `active`. Where the browser cannot, or battery saver refuses, nothing happens. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    // The browser drops the lock when the app goes to the background, so it is taken again on return.
    async function take() {
      if (document.visibilityState !== "visible") return;
      try {
        const taken = await navigator.wakeLock.request("screen");
        if (stopped) void taken.release();
        else {
          void lock?.release(); // coming back must not leave the earlier lock held
          lock = taken;
        }
      } catch {
        // Refused: the ticket still shows, the screen just dims as usual.
      }
    }
    void take();
    document.addEventListener("visibilitychange", take);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", take);
      void lock?.release();
    };
  }, [active]);
}
