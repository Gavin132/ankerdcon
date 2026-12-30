import { useSyncExternalStore } from "react";

/** Follows a media query, also when the screen is turned or resized. */
function mediaHook(query: string) {
  const subscribe = (changed: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", changed);
    return () => media.removeEventListener("change", changed);
  };
  const matches = () => window.matchMedia(query).matches;
  return () => useSyncExternalStore(subscribe, matches);
}

/** Tailwind's `md`: a tablet or a computer. For layout, use the `md:` classes instead. */
export const useIsWideScreen = mediaHook("(min-width: 768px)");

/** Tailwind's `xl`: a computer. For a page that shows more there than on a phone, not only the same thing wider. */
export const useIsDesktop = mediaHook("(min-width: 1280px)");
