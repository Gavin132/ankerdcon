import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { QUERY_KEYS } from "../constants";
import { useAuthStore } from "../store/auth.store";
import { getNow } from "../store/time.store";
import { getCalendar, getHotelRooms } from "../services/calendar.service";
import { getCurrentUser, getUsers } from "../services/users.service";
import { getRides } from "../services/rides.service";
import { getMealCategories, getMeals } from "../services/meals.service";
import { getCosplays } from "../services/cosplays.service";
import { getExpenses } from "../services/expenses.service";
import { getSettleUp } from "../services/settlements.service";
import { getBadges } from "../services/badges.service";
import { getActiveAnnouncements } from "../services/announcements.service";
import { getParkingSpots } from "../services/parking.service";
import { getTicketPoll } from "../services/ticketPolls.service";
import { tripIdOf } from "../utils/trips";
import { parseEventDate, toDateKey } from "../utils/date";
import { isMockMode } from "../lib/mockMode";

/** How many coming trips get their rooms, parking and ticket poll fetched ahead. */
const TRIPS_AHEAD = 3;

/**
 * Fetches what the screens read, once the app is open and online, so that all of it is there when the reception
 * is not, also screens that were never opened. What is fetched lands in the saved query cache (`lib/queryPersist`).
 * Failures are ignored: whatever the member opens fetches itself again.
 */
export function useOfflineCache(): void {
  const qc = useQueryClient();
  const signedIn = useAuthStore((s) => s.isAuthenticated);

  useEffect(() => {
    if (!signedIn || isMockMode()) return;

    async function fill() {
      if (navigator.onLine === false) return;
      // The code of the member's pages too: the service worker only keeps what has been asked for once. Not on a slow
      // or metered connection (Data Saver, 2G/3G): the data is worth having, a megabyte of code nobody asked for is not.
      const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      const frugal = !!link?.saveData || /^(slow-2g|2g|3g)$/.test(link?.effectiveType ?? "");
      if (!frugal) void Promise.allSettled([
        import("../pages/HubPage"), import("../pages/CalendarPage"), import("../pages/FinancePage"),
        import("../pages/CrewPage"), import("../pages/SettingsPage"), import("../pages/ProfilePage"),
        import("../pages/MealDetailPage"), import("../pages/RideDetailPage"),
        import("../pages/trip/TripLayout"), import("../pages/trip/TripOverviewTab"),
      ]);
      // Anything fetched in the last five minutes is left alone.
      const get = (queryKey: readonly unknown[], queryFn: () => Promise<unknown>) =>
        qc.prefetchQuery({ queryKey, queryFn, staleTime: 5 * 60_000 });

      const [events] = await Promise.all([
        qc.fetchQuery({ queryKey: QUERY_KEYS.calendar, queryFn: getCalendar, staleTime: 5 * 60_000 }).catch(() => []),
        get(QUERY_KEYS.currentUser, getCurrentUser),
        get(QUERY_KEYS.users, getUsers),
        get(QUERY_KEYS.rides, () => getRides()),
        get(QUERY_KEYS.meals, getMeals),
        get(QUERY_KEYS.mealCategories, getMealCategories),
        get(QUERY_KEYS.cosplays, getCosplays),
        get(QUERY_KEYS.expenses, getExpenses),
        get(QUERY_KEYS.settlements, getSettleUp),
        get(QUERY_KEYS.badges, getBadges),
        get(QUERY_KEYS.announcements, getActiveAnnouncements),
      ]);

      const today = toDateKey(getNow());
      const coming = events.filter((ev) => {
        const date = parseEventDate(ev.date);
        return date && toDateKey(date) >= today;
      });
      coming.sort((a, b) => parseEventDate(a.date)!.getTime() - parseEventDate(b.date)!.getTime());
      for (const tripId of [...new Set(coming.map(tripIdOf))].slice(0, TRIPS_AHEAD)) {
        void get(QUERY_KEYS.parking(tripId), () => getParkingSpots(tripId));
        void get(QUERY_KEYS.ticketPoll(tripId), () => getTicketPoll(tripId));
        const hotelDay = coming.find((ev) => tripIdOf(ev) === tripId && ev.is_hotel);
        if (hotelDay) void get(QUERY_KEYS.hotelRooms(hotelDay.id), () => getHotelRooms(hotelDay.id));
      }
    }

    // After the first screen has had the connection to itself.
    const timer = setTimeout(fill, 3000);
    window.addEventListener("online", fill);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", fill);
    };
  }, [signedIn, qc]);
}
