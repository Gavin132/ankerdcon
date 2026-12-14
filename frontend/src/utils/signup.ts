import { isOwnName } from "./people";

/** Your own place on a list of stored names, which may use an older name or your Discord username. */
export const ownEntries = (stored: string[], myNames: string[]): string[] => stored.filter((n) => isOwnName(myNames, n));

/** "Sam", or "3 personen", for a toast or a button. */
export const whoText = (names: string[]) => (names.length === 1 ? names[0] : `${names.length} personen`);
