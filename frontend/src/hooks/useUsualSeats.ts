import { useRides } from "./useRides";
import { useMyNames } from "./useUsers";
import { usualSeats } from "../utils/carSeats";

/** How many seats your car usually has; a function, so it is read when a form opens. */
export function useUsualSeats(): () => number {
  const { data: rides = [] } = useRides();
  const { isMine } = useMyNames();
  return () => usualSeats(rides, isMine);
}
