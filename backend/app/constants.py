"""Application-wide constants. No magic strings in routers or services."""

from __future__ import annotations


# ── Supabase table names ───────────────────────────────────────────
class Tables:
    PROFILES     = "profiles"
    RIDES        = "rides"
    MEALS        = "meals"
    MEAL_CATEGORIES = "meal_categories"
    EVENTS       = "events"
    EVENT_DAYS   = "event_days"
    BADGES       = "badges"
    EVENT_GROUPS = "event_groups"
    HOTEL_ROOMS  = "hotel_rooms"
    COSPLAYS       = "cosplays"
    EXPENSES       = "expenses"
    EXPENSE_SHARES = "expense_shares"
    SETTLEMENTS    = "settlements"
    ANNOUNCEMENTS  = "announcements"
    CHANGELOG_ENTRIES = "changelog_entries"
    WHITELIST      = "whitelist"
    STORY_PHOTOS   = "story_photos"
    STORY_SEEN     = "story_seen"
    FEEDBACK       = "feedback"
    PUSH_SUBSCRIPTIONS = "push_subscriptions"
    PARKING_SPOTS  = "parking_spots"
    RIDE_COSTS     = "ride_costs"
    TICKET_POLLS   = "ticket_polls"
    TICKET_VOTES   = "ticket_votes"
    TICKET_MARKS   = "ticket_marks"
    TRANSPORT_ANSWERS = "transport_answers"
    RIDE_PLAN_PINS = "ride_plan_pins"
    MEETING_POINTS = "meeting_points"
    MEETING_ANSWERS = "meeting_answers"
    CAR_CALL_UNSURE = "car_call_unsure"
    IMPERSONATION_LOG = "impersonation_log"


# ── API ───────────────────────────────────────────────────────────
API_PREFIX = "/api"
