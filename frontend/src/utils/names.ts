import type { OneOrMoreNames } from "../types";

export const namesOf = (payload: OneOrMoreNames): string[] => payload.user_names ?? [payload.user_name];
