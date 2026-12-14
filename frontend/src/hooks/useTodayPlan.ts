import { useCalendar, useHotelRooms } from "./useCalendar";
import { useMeals } from "./useMeals";
import { useParkingSpots } from "./useParking";
import { useRides } from "./useRides";
import { useMyNames } from "./useUsers";
import { useTimeStore } from "../store/time.store";
import { buildTrip, currentTripId, tripPhase, type Trip } from "../utils/trips";
import { todayPlan, type TodayPlan } from "../utils/today";

/** The trip that is under way today and what you need from it, or null when you are not on one today. */
export function useTodayPlan(): { trip: Trip; plan: TodayPlan } | null {
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const { data: meals = [] } = useMeals();
  const { myNames } = useMyNames();
  useTimeStore((s) => s.override); // re-render when the time-travel override changes

  const tripId = currentTripId(events, myNames);
  const found = tripId ? buildTrip(events, tripId) : null;
  const trip = found && tripPhase(found) === "live" ? found : null;
  const hotelDay = trip?.days.find((d) => d.ev.is_hotel)?.ev;
  const { data: rooms = [] } = useHotelRooms(hotelDay?.id ?? "", { enabled: !!hotelDay });
  const { data: spots = [] } = useParkingSpots(trip?.id);

  const plan = trip ? todayPlan(trip, { rides, meals, rooms, spots, myNames }) : undefined;
  return trip && plan ? { trip, plan } : null;
}
