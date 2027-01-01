import { useCurrentUser, useUsers } from "./useUsers";
import { groupPeople } from "../utils/people";

/**
 * Whether the signed-in member is on a list of stored names (participants, passengers), under any of their names.
 * `null` until the member's profile is known: answering "no" meanwhile showed "Aanmelden" and then flipped it.
 */
export function useIsOnList(names: string[]): boolean | null {
  const { data: users } = useUsers();
  const { data: me } = useCurrentUser();
  if (!me || !users) return null;
  return groupPeople(names, users).some((person) => person.user?.id === me.id);
}
