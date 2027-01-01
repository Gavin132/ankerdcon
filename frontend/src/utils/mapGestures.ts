/** A map in the middle of a page: one finger (or the wheel) scrolls the page, two fingers move the map. */
export const touchMap = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
export const PAGE_MAP = { scrollWheelZoom: false, dragging: !touchMap } as const;
