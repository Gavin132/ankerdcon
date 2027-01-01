import { create } from "zustand";

const STORAGE_KEY = "ankerd-live-countdown";

interface CountdownState {
  /** Count down to an event in days, hours, minutes and seconds instead of "nog 8 dagen". Off until somebody wants it. */
  live: boolean;
  toggle: () => void;
}

function initial(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

/** A choice for this device, like the theme: it is about the screen you are looking at. */
export const useCountdownStore = create<CountdownState>((set, get) => ({
  live: initial(),
  toggle: () => {
    const live = !get().live;
    try {
      localStorage.setItem(STORAGE_KEY, live ? "on" : "off");
    } catch {}
    set({ live });
  },
}));
