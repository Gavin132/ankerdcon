/** What the server said was wrong, or `fallback` when it said nothing. */
export const errorText = (e: unknown, fallback: string): string => (e instanceof Error && e.message ? e.message : fallback);
