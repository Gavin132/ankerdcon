/**
 * What the server said was wrong, or `fallback` when it said nothing (no connection, a crash). Only our own errors carry
 * a sentence for people; the browser's own ("Failed to execute…") are in English and about code.
 */
export const errorText = (e: unknown, fallback: string): string =>
  e instanceof Error && ["ApiError", "Error"].includes(e.name) && e.message ? e.message : fallback;
