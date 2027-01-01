/**
 * Backend API route constants — no magic strings in API calls.
 * All identifiers must be pre-encoded at the call site (encodeURIComponent).
 */
export const apiRoutes = {
  // ── Rides ───────────────────────────────────────────────────────
  rides: {
    base:                     "/api/rides/",
    answers:                  (tripId: string) => `/api/rides/answers/${encodeURIComponent(tripId)}`,
    byId:                     (id: string | number) => `/api/rides/${id}`,
    claim:                    (id: string | number) => `/api/rides/${id}/claim`,
    leave:                    (id: string | number) => `/api/rides/${id}/leave`,
    late:                     (id: string | number) => `/api/rides/${id}/late`,
    remove:                   (id: string | number) => `/api/rides/${id}/remove`,
    restaurantDriver:         (id: string | number) => `/api/rides/${id}/restaurant-driver`,
    restaurantDriverLeave:    (id: string | number) => `/api/rides/${id}/restaurant-driver/leave`,
    restaurantDriverAssign:   (id: string | number) => `/api/rides/${id}/restaurant-driver/assign`,
    restaurantDriverUnassign: (id: string | number) => `/api/rides/${id}/restaurant-driver/unassign`,
  },

  // ── Cosplays ─────────────────────────────────────────────────────
  cosplays: {
    base:  "/api/cosplays/",
    byId:  (id: string) => `/api/cosplays/${id}`,
    image: "/api/cosplays/images",
  },

  // ── Event-day photo stories ─────────────────────────────────────
  stories: {
    /** `takenOn`: a day just before or after the event (the photos of it, or the date a new photo was taken). */
    byDay:   (eventDayId: string, takenOn?: string | null) => `/api/stories/${eventDayId}${takenOn ? `?taken_on=${takenOn}` : ""}`,
    photo:   (photoId: string) => `/api/stories/photos/${photoId}`,
    download: (photoId: string) => `/api/stories/photos/${photoId}/download`,
    downloadAll: (eventDayId: string, takenOn?: string | null) => `/api/stories/${eventDayId}/download-all${takenOn ? `?taken_on=${takenOn}` : ""}`,
    seen:    (eventDayId: string) => `/api/stories/${eventDayId}/seen`,
    byUser:  (identifier: string) => `/api/stories/user/${encodeURIComponent(identifier)}`,
    summary: (eventDayIds: string[]) => `/api/stories/summary?event_day_ids=${eventDayIds.map(encodeURIComponent).join(",")}`,
  },

  // ── Meals ────────────────────────────────────────────────────────
  meals: {
    base:       "/api/meals/",
    byId:       (id: string) => `/api/meals/${id}`,
    rsvp:       (id: string) => `/api/meals/${id}/rsvp`,
    cancelRsvp: (id: string) => `/api/meals/${id}/cancel-rsvp`,
  },

  mealCategories: "/api/meal-categories",

  discord: {
    carCall: (tripId: string) => `/api/discord/car-call/${encodeURIComponent(tripId)}`,
    carCallUnsure: (tripId: string) => `/api/discord/car-call/${encodeURIComponent(tripId)}/unsure`,
  },
  ticketPolls: {
    trip:   (tripId: string) => `/api/ticket-polls/${encodeURIComponent(tripId)}`,
    vote:   (tripId: string) => `/api/ticket-polls/${encodeURIComponent(tripId)}/vote`,
    bought: (tripId: string) => `/api/ticket-polls/${encodeURIComponent(tripId)}/bought`,
    options: (tripId: string) => `/api/ticket-polls/${encodeURIComponent(tripId)}/options`,
    closed: (tripId: string) => `/api/ticket-polls/${encodeURIComponent(tripId)}/closed`,
    marks:  (tripId: string) => `/api/ticket-polls/${encodeURIComponent(tripId)}/marks`,
  },

  rideCosts: {
    base:     "/api/ride-costs",
    trip:     (tripId: string) => `/api/ride-costs/${encodeURIComponent(tripId)}`,
    ask:      (tripId: string) => `/api/ride-costs/${encodeURIComponent(tripId)}/ask`,
    paid:     (tripId: string) => `/api/ride-costs/${encodeURIComponent(tripId)}/paid`,
  },

  // ── Payments ─────────────────────────────────────────────────────

  // ── Expenses ──────────────────────────────────────────────────────
  expenses: {
    base:         "/api/expenses/",
    byId:         (id: string) => `/api/expenses/${id}`,
    myShare:      (id: string) => `/api/expenses/${id}/my-share`,
    item:         (id: string, itemId: string) => `/api/expenses/${id}/items/${itemId}`,
    receipt:      "/api/expenses/receipt",
    receiptScan:  "/api/expenses/receipt/scan",
    claimShare:   (shareId: string) => `/api/expenses/shares/${shareId}/claim`,
    confirmShare: (shareId: string) => `/api/expenses/shares/${shareId}/confirm`,
    reopenShare:  (shareId: string) => `/api/expenses/shares/${shareId}/reopen`,
  },
  settlements: {
    base:    "/api/settlements/",
    ask:     "/api/settlements/ask",
    byId:    (id: string) => `/api/settlements/${id}`,
    paid:    (id: string) => `/api/settlements/${id}/paid`,
    confirm: (id: string) => `/api/settlements/${id}/confirm`,
    undo:    (id: string) => `/api/settlements/${id}/undo`,
  },

  // ── Calendar ─────────────────────────────────────────────────────
  calendar: {
    base:         "/api/calendar/",
    feedUrl:      "/api/calendar/feed-url",
    rsvpBulk:     (id: string) => `/api/calendar/${id}/rsvp/bulk`,
    leaveBulk:    (id: string) => `/api/calendar/${id}/leave/bulk`,
    hotelRooms:   (eventId: string) => `/api/calendar/${eventId}/hotel-rooms`,
    hotelRoomsBulk: (eventId: string) => `/api/calendar/${eventId}/hotel-rooms/bulk`,
    hotelRoom:    (eventId: string, roomId: string) => `/api/calendar/${eventId}/hotel-rooms/${roomId}`,
    assignRoom:   (eventId: string, roomId: string) => `/api/calendar/${eventId}/hotel-rooms/${roomId}/assign`,
    leaveRoom:    (eventId: string, roomId: string) => `/api/calendar/${eventId}/hotel-rooms/${roomId}/leave`,
  },

  // ── Users ────────────────────────────────────────────────────────
  users: {
    base:        "/api/users/",
    me:          "/api/users/me",
    onboarding:  "/api/users/me/onboarding",
    preferences: "/api/users/preferences",
    name:        "/api/users/name",
    banner:      "/api/users/banner",
    avatar:      "/api/users/avatar",
    linkDiscord: "/api/users/me/link-discord",
    discord:     "/api/users/me/discord",
    exportMe:    "/api/users/me/export",
    deletionRequest: "/api/users/me/deletion-request",
    testNotification: "/api/users/me/test-notification",
    byId:        (identifier: string) => `/api/users/${identifier}`,
    location:    (identifier: string) => `/api/users/${identifier}/location`,
  },

  // ── Badges ────────────────────────────────────────────────────────
  badges: {
    base: "/api/badges/",
  },

  // ── Announcements ────────────────────────────────────────────────
  announcements: {
    active: "/api/announcements/active",
  },

  feedback: "/api/feedback/",

  push: {
    subscribe: "/api/push/subscribe",
    all: "/api/push/subscriptions",
  },

  // ── Weather — a caching proxy in front of Open-Meteo, see WeatherRoutes ──
  weather: {
    geocode: "/api/weather/geocode",
    forecast: "/api/weather/forecast",
    archive: "/api/weather/archive",
  },

  // ── Parking spots (crew map) ─────────────────────────────────────
  parking: {
    byTrip: (tripId: string) => `/api/parking/${encodeURIComponent(tripId)}`,
  },

  // ── Meeting points (today block) ─────────────────────────────────
  meetings: {
    byTrip: (tripId: string) => `/api/meetings/${encodeURIComponent(tripId)}`,
    byId: (tripId: string, id: string) => `/api/meetings/${encodeURIComponent(tripId)}/${encodeURIComponent(id)}`,
    answer: (tripId: string, id: string) => `/api/meetings/${encodeURIComponent(tripId)}/${encodeURIComponent(id)}/answer`,
  },

  changelog: {
    base: "/api/changelog/",
  },

  // ── Admin ─────────────────────────────────────────────────────────
  admin: {
    stats: "/api/admin/stats",
    remind: (tripId: string) => `/api/admin/trips/${encodeURIComponent(tripId)}/remind`,
    cdn:   "/api/admin/cdn",
    cdnDownload: "/api/admin/cdn/download",
    quickUpload: "/api/admin/quick-upload",
    uploadImage: (kind: "event-cover" | "badge") => `/api/admin/uploads/${kind}`,

    users: {
      base:             "/api/admin/users",
      byId:             (id: string) => `/api/admin/users/${id}`,
      bulkDelete:       "/api/admin/users/bulk-delete",
      bulkDeactivate:   "/api/admin/users/bulk-deactivate",
      impersonate:      (id: string) => `/api/admin/impersonate/${id}`,
      impersonateLog:   "/api/admin/impersonate-log",
      merge:            (id: string) => `/api/admin/users/${id}/merge`,
    },

    rides: {
      base:        "/api/admin/rides",
      byId:        (id: string) => `/api/admin/rides/${id}`,
      passenger:   (id: string, p: string) => `/api/admin/rides/${id}/passengers/${encodeURIComponent(p)}`,
      bulkDelete:  "/api/admin/rides/bulk-delete",
    },

    parking: {
      base: "/api/admin/parking",
      byId: (id: string) => `/api/admin/parking/${id}`,
    },

    planningPins: {
      base: "/api/admin/planning/pins",
      byRide: (rideId: string) => `/api/admin/planning/pins/${rideId}`,
    },

    meals: {
      base:        "/api/admin/meals",
      byId:        (id: string) => `/api/admin/meals/${id}`,
      participant: (id: string, p: string) => `/api/admin/meals/${id}/participants/${encodeURIComponent(p)}`,
      bulkDelete:  "/api/admin/meals/bulk-delete",
    },

    mealCategories: {
      base: "/api/admin/meal-categories",
      byId: (id: string) => `/api/admin/meal-categories/${id}`,
    },

    events: {
      base:         "/api/admin/events",
      byId:         (id: string) => `/api/admin/events/${id}`,
      bulkDelete:   "/api/admin/events/bulk-delete",
      bulkSetGroup: "/api/admin/events/bulk-set-group",
      allDays:      "/api/admin/event-days",
      move:         (eventId: string) => `/api/admin/events/${eventId}/move`,
      days:         (eventId: string) => `/api/admin/events/${eventId}/days`,
      dayById:      (dayId: string) => `/api/admin/event-days/${dayId}`,
      dayParticipant: (dayId: string, p: string) => `/api/admin/event-days/${dayId}/participants/${encodeURIComponent(p)}`,
      dayBulkRsvp:  (dayId: string) => `/api/admin/event-days/${dayId}/bulk-rsvp`,
      hotelRooms:   (eventId: string) => `/api/admin/calendar/${eventId}/hotel-rooms`,
      hotelRoomById:(eventId: string, roomId: string) => `/api/admin/calendar/${eventId}/hotel-rooms/${roomId}`,
    },

    eventGroups: {
      base:       "/api/admin/event-groups",
      byId:       (id: string) => `/api/admin/event-groups/${id}`,
      bulkDelete: "/api/admin/event-groups/bulk-delete",
    },

    badges: {
      base:         "/api/admin/badges",
      byId:         (id: string) => `/api/admin/badges/${id}`,
      reorder:      "/api/admin/badges/reorder",
      assignUser:   (userId: string, badgeId: string) => `/api/admin/users/${userId}/badges/${badgeId}`,
      unassignUser: (userId: string, badgeId: string) => `/api/admin/users/${userId}/badges/${badgeId}`,
    },

    feedback: {
      base: "/api/admin/feedback",
      byId: (id: string) => `/api/admin/feedback/${id}`,
    },

    announcements: {
      base: "/api/admin/announcements",
      byId: (id: string) => `/api/admin/announcements/${id}`,
    },

    whitelist: {
      base: "/api/admin/whitelist",
      byId: (id: string) => `/api/admin/whitelist/${id}`,
    },

    changelog: {
      base: "/api/admin/changelog",
      byId: (id: string) => `/api/admin/changelog/${id}`,
    },

    expenses: {
      byId: (id: string) => `/api/admin/expenses/${id}`,
      item: (id: string, itemId: string) => `/api/admin/expenses/${id}/items/${itemId}`,
    },

    expenseShares: {
      byId: (id: string) => `/api/admin/expense-shares/${id}`,
    },
  },
} as const;
