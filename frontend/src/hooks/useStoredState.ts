import { useCallback, useState } from "react";

/** The saved value for `key`, or `initial` when there is none, it cannot be read or it no longer fits (`valid`). */
export function readStored<T>(key: string, initial: T, valid: (value: unknown) => value is T): T {
  try {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return initial;
    const value: unknown = JSON.parse(raw);
    return valid(value) ? value : initial;
  } catch {
    return initial;
  }
}

/**
 * `useState` that survives a reload of the tab (kept in sessionStorage, so a new visit starts fresh).
 * For a page's filters: an accidental reload must not throw them away.
 */
export function useStoredState<T>(key: string, initial: T, valid: (value: unknown) => value is T) {
  const [value, setValue] = useState<T>(() => readStored(key, initial, valid));
  const set = useCallback(
    (next: T) => {
      setValue(next);
      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        // storage full or blocked: the filter just will not survive a reload
      }
    },
    [key],
  );
  return [value, set] as const;
}
