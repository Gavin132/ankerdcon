import { create } from "zustand";

const STORAGE_KEY = "ankerd-event-card";

interface EventCardState {
  /** The event page's card starts folded to one line once you are signed up. */
  autoCollapse: boolean;
  toggle: () => void;
}

function initial(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "open";
  } catch {
    return true;
  }
}

/** A choice for this device, like the theme: it is about the screen you are looking at. */
export const useEventCardStore = create<EventCardState>((set, get) => ({
  autoCollapse: initial(),
  toggle: () => {
    const autoCollapse = !get().autoCollapse;
    try {
      localStorage.setItem(STORAGE_KEY, autoCollapse ? "fold" : "open");
    } catch {}
    set({ autoCollapse });
  },
}));
