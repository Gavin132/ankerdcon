import { useSyncExternalStore } from "react";

/**
 * One timer for everything that changes with the clock (a ride that is about to leave): twenty rows used to start
 * twenty intervals. The timer runs only while at least one component is listening.
 */
function tickHook(every: number): () => number {
  const listeners = new Set<() => void>();
  let ticks = 0;
  let timer: number | undefined;

  function subscribe(listener: () => void) {
    listeners.add(listener);
    if (timer === undefined) {
      timer = window.setInterval(() => {
        ticks++;
        listeners.forEach((l) => l());
      }, every);
    }
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && timer !== undefined) {
        window.clearInterval(timer);
        timer = undefined;
      }
    };
  }

  const read = () => ticks;
  return () => useSyncExternalStore(subscribe, read, read);
}

/** Re-renders the component every 30 seconds, sharing one timer with every other component that uses it. */
export const useClockTick = tickHook(30_000);

/** The same every second. Only for a small component that shows seconds: all of it renders again each time. */
export const useSecondTick = tickHook(1000);
