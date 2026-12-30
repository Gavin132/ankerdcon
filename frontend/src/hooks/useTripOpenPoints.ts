import { useMemo } from "react";
import { useHotelRooms } from "./useCalendar";
import { useExpenses } from "./useExpenses";
import { useMeals } from "./useMeals";
import { useRides, useTransportAnswers } from "./useRides";
import { useTicketMarks, useTicketPoll } from "./useTicketPoll";
import { useUsers } from "./useUsers";
import { openPoints } from "../utils/openPoints";
import { isIn } from "../utils/people";
import { tripPeople, type Trip } from "../utils/trips";

/** For admins: who of an event still has to arrange what, with the two things that are about the event itself. */
export function useTripOpenPoints(trip: Trip) {
  const hotelDay = trip.days.find((d) => d.ev.is_hotel)?.ev;
  const { data: users = [], isLoading: l1 } = useUsers();
  const { data: rides = [], isLoading: l2 } = useRides();
  const { data: meals = [], isLoading: l3 } = useMeals();
  const { data: expenses = [], isLoading: l4 } = useExpenses();
  const { data: rooms = [], isLoading: l5 } = useHotelRooms(hotelDay?.id ?? "", { enabled: !!hotelDay });
  const { data: answers = [], isLoading: l6 } = useTransportAnswers(trip.id);
  const { data: marks = [], isLoading: l7 } = useTicketMarks(trip.id);
  const { data: poll } = useTicketPoll(trip.id);

  const rows = useMemo(
    () => openPoints(trip, { users, rides, meals, rooms, answers, expenses, marks }),
    [trip, users, rides, meals, rooms, answers, expenses, marks],
  );
  const notVoted = useMemo(() => {
    if (poll?.status !== "open") return 0;
    const voters = new Set(poll.votes.map((v) => v.voter.toLowerCase()));
    return tripPeople(trip, users).filter((p) => !isIn(p, voters)).length;
  }, [poll, trip, users]);

  return {
    rows,
    isLoading: l1 || l2 || l3 || l4 || l5 || l6 || l7,
    /** A hotel with no room in the app yet: nobody is "without a room" then, so it is said once. */
    roomsMissing: !!hotelDay && !l5 && rooms.length === 0,
    /** Signed up and not voted in an open ticket poll. */
    notVoted,
  };
}
