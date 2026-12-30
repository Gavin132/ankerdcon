import type { TripTabId } from "../utils/trips";

/** The tabs of an event in Beheer. */
export type AdminTripTab = "people" | "transport" | "tickets" | "money" | "more";

/**
 * Frontend route constants — no magic strings in navigate() or <Navigate>.
 * Use `.pattern` variants for react-router `path` props.
 */
export const routes = {
  hub:        "/",
  login:      "/login",
  onboarding: "/onboarding",
  calendar:   "/calendar",
  finance:    "/finance",
  crew:       "/crew",
  settings:   "/settings",
  notifications: "/settings/notifications",
  changelog:  "/settings/changelog",
  /** Deliberately throws on render, to test `ErrorBoundary`'s fallback screen. */
  testError: "/test-error",

  /** Financiën with one expense's detail drawer already open. */
  expense: {
    view: (id: string) => `/finance?expense=${encodeURIComponent(id)}`,
  },

  /** Financiën with one settlement (Afrekenen) already open. */
  settlement: {
    view: (id: string) => `/finance?settle=${encodeURIComponent(id)}`,
  },

  /** Financiën with what you still owe one member (Afrekenen) already open. */
  settleWith: {
    view: (memberId: string) => `/finance?with=${encodeURIComponent(memberId)}`,
  },

  /** Financiën showing only one trip's expenses. */
  tripExpenses: {
    view: (tripId: string) => `/finance?trip=${encodeURIComponent(tripId)}`,
  },

  /**
   * The Event tab. Resolves to whichever trip is current, on its page unless a
   * specific `tab` (a sheet over it) is asked for.
   */
  currentTrip: {
    base:    "/trip",
    tab:     (tab: TripTabId) => `/trip/${tab}`,
    pattern: "/trip/:tab?",
  },

  /**
   * One trip: every day of a multi-day event (by `multi_day_id`), or a
   * single event day (by its id). `tab` opens that part as a sheet over
   * Overzicht and `day` preselects one day of the trip — both are query
   * params, not path segments, so opening/closing a sheet never changes
   * which route is matched and never remounts (or scroll-resets) Overzicht
   * underneath it.
   */
  trip: {
    view: (tripId: string, tab: TripTabId = "overview", day?: string) => {
      const params = new URLSearchParams();
      if (tab !== "overview") params.set("sheet", tab);
      if (day) params.set("day", day);
      const qs = params.toString();
      return `/trips/${encodeURIComponent(tripId)}${qs ? `?${qs}` : ""}`;
    },
    pattern: "/trips/:tripId",
  },

  profile: {
    /** Build the URL for a user profile page. The id is URI-encoded automatically. */
    view:    (userId: string) => `/profile/${encodeURIComponent(userId)}`,
    pattern: "/profile/:userId",
  },

  /** A single event day. Redirects to that day on its trip's Overzicht tab. */
  event: {
    view:    (id: string) => `/events/${id}`,
    pattern: "/events/:id",
  },

  meal: {
    view:    (id: string) => `/meals/${id}`,
    pattern: "/meals/:id",
  },

  ride: {
    view:    (id: string) => `/rides/${id}`,
    pattern: "/rides/:id",
  },

  /**
   * Paths from before the navigation rework. Each one only redirects to its
   * new home, so bookmarks, shared links and Discord messages keep working.
   */
  legacy: {
    transport:     "/transport",
    food:          "/food",
    more:          "/more",
    members:       "/members",
    acties:        "/acties",
    notifications: "/notifications",
    changelog:     "/changelog",
    stories:       "/stories",
    eventHotel:    "/events/:id/hotel",
    eventCosplays: "/events/:id/cosplays",
    /** "Inloggen als" is in the sheet of a member now. */
    impersonate:   "/admin/impersonate",
  },

  admin: {
    base:              "/admin",
    /** Everything about one trip. `tab` is one of its tabs, `show` narrows "Wie moet nog wat" to one kind. */
    trip: {
      view: (tripId: string, tab?: AdminTripTab, show?: string) => {
        const qs = new URLSearchParams({ ...(tab && tab !== "people" ? { tab } : {}), ...(show ? { show } : {}) }).toString();
        return `/admin/trip/${encodeURIComponent(tripId)}${qs ? `?${qs}` : ""}`;
      },
      pattern: "/admin/trip/:tripId",
    },
    users:             "/admin/users",
    rides:             "/admin/rides",
    planning:          "/admin/planning",
    meals:             "/admin/meals",
    mealCategories:    "/admin/meal-categories",
    events:            "/admin/events",
    eventGroups:       "/admin/event-groups",
    badges:            "/admin/badges",
    whitelist:         "/admin/whitelist",
    betalingen:        "/admin/betalingen",
    tickets:           "/admin/tickets",
    announcements:     "/admin/announcements",
    changelog:         "/admin/changelog",
    previewOnboarding: "/admin/preview/onboarding",
    timeTravel:        "/admin/time-travel",
    screens:           "/admin/screens",
    cdn:               "/admin/cdn",
    parking:           "/admin/parking",
    feedback:          "/admin/feedback",
  },
} as const;
