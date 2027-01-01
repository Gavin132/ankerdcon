import { create } from "zustand";

export type ToastType = "success" | "error" | "info";

interface Toast {
  id: string;
  type: ToastType;
  message: string;
  /** A toast with a key replaces the one with the same key, so ticking four days does not stack four messages. */
  key?: string;
  /** A button in the toast ("Ongedaan maken"). A toast with one stays longer, so there is time to reach it. */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

const DURATION_MS = 3500;
const ACTION_DURATION_MS = 7000;

interface ToastStore {
  toasts: Toast[];
  addToast: (type: ToastType, message: string, key?: string, action?: ToastAction) => void;
  removeToast: (id: string) => void;
  /** Keeps a toast on screen while a pointer or the keyboard is on it, and lets it go shortly after. */
  holdToast: (id: string) => void;
  releaseToast: (id: string) => void;
}

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const AFTER_HOLD_MS = 2500;

export const useToastStore = create<ToastStore>((set, get) => ({
  toasts: [],
  addToast: (type, message, key, action) => {
    const id = Math.random().toString(36).slice(2);
    set((s) => ({ toasts: [...s.toasts.filter((t) => !key || t.key !== key), { id, type, message, key, action }] }));
    timers.set(id, setTimeout(() => get().removeToast(id), action ? ACTION_DURATION_MS : DURATION_MS));
  },
  removeToast: (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
  holdToast: (id) => {
    clearTimeout(timers.get(id));
    timers.delete(id);
  },
  releaseToast: (id) => {
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => get().removeToast(id), AFTER_HOLD_MS));
  },
}));

// After a read-only notice, the generic "kon niet ..." error of the screen that tried (which does not
// know why) would only contradict it.
let quietErrorsUntil = 0;
const QUIET_ERRORS_MS = 2000;

/** Tells a read-only member why nothing happened, and keeps the error toast that follows quiet. */
export function toastReadOnly(message: string): void {
  quietErrorsUntil = Date.now() + QUIET_ERRORS_MS;
  useToastStore.getState().addToast("info", message);
}

/** Convenience function — call outside React components. */
export function toast(type: ToastType, message: string, key?: string): void {
  if (type === "error" && Date.now() < quietErrorsUntil) return;
  // Whatever the screen thinks went wrong: without a connection that is the reason, and the thing to know.
  if (type === "error" && typeof navigator !== "undefined" && navigator.onLine === false) {
    message = "Geen internetverbinding. Dit kan weer als je online bent.";
  }
  useToastStore.getState().addToast(type, message, key);
}

/** A done-it message with a way back, for an action that is taken on one tap. */
export function toastUndo(message: string, undo: () => void): void {
  useToastStore.getState().addToast("success", message, "undo", { label: "Ongedaan maken", run: undo });
}
