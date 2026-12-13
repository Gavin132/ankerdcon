import { useSyncExternalStore } from "react";

/** Tailwind's `md`: a tablet or a computer. */
const QUERY = "(min-width: 768px)";

function subscribe(changed: () => void) {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", changed);
  return () => media.removeEventListener("change", changed);
}

/** True from tablet width up, and it follows a turned or resized screen. For layout, use the `md:` classes instead. */
export const useIsWideScreen = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
