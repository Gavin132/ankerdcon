import { useSyncExternalStore } from "react";

/**
 * One timer for every row that shows something that changes with the clock (a ride that is about to leave): twenty
 * rows used to start twenty intervals. The timer runs only while at least one row is listening.
 */
const listeners = new Set<() => void>();
let ticks = 0;
let timer: number | undefined;

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (timer === undefined) {
    timer = window.setInterval(() => {
      ticks++;
      listeners.forEach((l) => l());
    }, 30_000);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
}

/** Re-renders the component every 30 seconds, sharing one timer with every other component that uses it. */
export function useClockTick(): number {
  return useSyncExternalStore(subscribe, () => ticks, () => ticks);
}
