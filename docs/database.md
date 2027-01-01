# Database

Postgres on Supabase. Only the backend talks to it (see
[architecture.md](architecture.md#one-backend-in-front-of-everything)).

- [Conventions](#conventions)
- [Tables](#tables)
- [Relationships](#relationships)
- [Migrations](#migrations)
- [Checking what has been applied](#checking-what-has-been-applied)
- [A fresh database](#a-fresh-database)
- [Storage](#storage)

---

## Conventions

- **Service role only.** Every table has row-level security **on** and **no
  policies**, and the `service_role` has all privileges. The backend connects with
  the secret key; nothing else can read or write. A table created with a raw
  `CREATE TABLE` gets no grants automatically, so a migration that creates a table
  must also `GRANT ALL ON <table> TO service_role` (that is what the `…b_grants`
  migrations fix).
- **Ids** are UUIDs (`gen_random_uuid()`), except `story_seen`, which is keyed by
  `(user_name, event_day_id)`.
- **Dates on events are text.** `event_days.date` holds `YYYY-MM-DD` (older data
  and some forms use `DD-MM-YYYY`); the frontend parses both
  (`utils/date.ts` → `parseEventDate`). Timestamps elsewhere are `timestamptz`.
- **People are stored by name** in most arrays (`participants`, `passengers`,
  `occupants`, `paid_by`, `uploaded_by`), which is why a profile keeps its former
  names in `aliases`. Newer tables key on `profiles.id` instead (settlements).
- **Changing a list column safely.** A sign-up edits a whole list (`participants`, `passengers`,
  `occupants`, `restaurant_drivers`). `app/core/atomic.py` → `update_list` writes the new list only
  while the column still holds what was read, and otherwise reads again and redoes the change,
  so two people signing up at once both stay in and nobody takes a seat that was just filled.
  Use it for any new endpoint that edits such a list; do not read, edit and write it back by hand.
- **Array columns** (`text[]`) hold participants, passengers, occupants and
  notification categories; `jsonb` holds ticket types, restaurant cars and
  changelog items.

## Tables

### People and access

| Table | Purpose | Notes |
| --- | --- | --- |
| `profiles` | One row per member | `id` is the Supabase auth user id. `name`, `aliases` (former names), `discord_id`, `discord_username`, `email`, `avatar_url`, banner (`banner_color`, `banner_url`, `banner_position`), `color`, `font`, `bio`, `car_description` / `car_color` (v2.54), `pronouns`, `phone_number`, `live_location_ping` (JSON text), `badge_ids`, `is_viewer` (read-only member, see [features.md](features.md#read-only-members-kijkers)), `notification_categories` (the keys of `NotificationCategory`; `feedback_submitted` and `new_user` are admin-only and not set by default), `notify_own_trips_only` (only hear about activities and expenses of trips you go on; default true), `quiet_hours_start` / `quiet_hours_end` (hours 0-23, Dutch time; both NULL: no quiet hours; no category DM or push in between, see migration v2.44), `allow_dm`, `show_greeting`, `is_admin`, `is_active`, `is_first_login`, `onboarding_completed`, `avatar_synced_at` (when the avatar was
last refreshed from Discord/Google — see [security.md](security.md#authentication)), `avatar_custom`
(true once a member uploads their own picture — stops the resync from overwriting it). Created by the backend after a whitelisted login, or by an admin as a stub (a *placeholder*: no email, discord_username or avatar) that is claimed at first login or merged into the real profile by an admin ([security.md](security.md#placeholders-and-merging), which lists every table and column a merge rewrites). Never by a database trigger. |
| `whitelist` | Who may log in | `discord_id` and/or `email`; one of them is required. `viewer`: whoever gets in through this entry gets a read-only account. |
| `push_subscriptions` | Web push, per device | `user_name`, `endpoint` (unique — a device's own push-service URL, upserted on resubscribe, deleted when a push comes back 404/410), `p256dh`, `auth`. See [deployment.md#web-push](deployment.md#web-push). |
| `parking_spots` | Where a driver's car is parked, for the crew map | `trip_id` (plain text, not a foreign key — see the migration's own header for why), `driver`, `lat`/`lng`, `placed_by`. `UNIQUE (trip_id, driver)`: one row per driver per trip, upserted. |
| `meeting_points` | A time and place to gather on a day of a trip | `trip_id` (plain text, like `parking_spots`), `day_id` (cascades), `meet_at` (text, Dutch time), `place`, `purpose` (nullable, v2.53), `created_by`. |
| `meeting_answers` | Who is coming to a meeting point, and who is later | `meeting_id` (cascades) + `user_name` are the key, `answer` (`coming` or `late`). |
| `ride_costs` | What a driver spent on a trip, for the ride-cost overview in Financiën | `trip_id` (plain text, like `parking_spots`), `driver`, `total_amount` (the one amount the trip cost the driver), `payment_url` (the driver's link, one for everybody because the shares are equal), `asked_at`, `parking_amount` (unused since the amounts became one: always 0, an older value is added to `total_amount` when read), `updated_at`. `UNIQUE (trip_id, driver)`. `rides.distance_km` / `distance_source` are unused leftovers of an earlier by-distance version. |
| `ride_plan_pins` | Where the admins put a car on the planning map (Admin > Planning), never shown to members | `ride_id` (primary key, cascades with the ride), `lat`, `lng`, `updated_at`. |
| `ticket_polls` | The ticket vote on a trip ("Kaartverkoop"): one per trip, open until an admin says who bought the tickets | `event_id` (the real parent event, `UNIQUE`, cascades), `status` (`open` or `bought`), `options` (jsonb `[{id, label, price}]`, own ids `o1`, `o2`… because `events.ticket_types` has none), `buyer` (a name), `chosen_option`, `created_at`, `bought_at`. |
| `ticket_votes` | One vote per member per ticket vote | `poll_id` (cascades), `voter` (a name), `choice` (an option id, or `unsure`), `updated_at`. `UNIQUE (poll_id, voter)`. Kept after the tickets are bought. |
| `badges` | Badge definitions | `name`, `description`, `image_url`, `display_order`. Members reference them through `profiles.badge_ids`. |

### Events

| Table | Purpose | Notes |
| --- | --- | --- |
| `events` | A **trip**, one row per convention | `event_name`, `event_group_id` (series label), `location` + `location_lat`/`location_lng` + `location_maps_url`, `description`, `image_url`, hotel (`is_hotel`, `hotel_location` + `hotel_location_lat`/`hotel_location_lng` + `hotel_location_maps_url`, `hotel_info`), `event_type` (`con`/`gathering`/`concert`/NULL — shown at the top of the ticket card; `is_party` is the old boolean it replaced, left in place but unread), links and tickets (`website`, `ticket_url`, `ticket_sale_start`, `ticket_types` jsonb), practical info (`parking_info`, `locker_info`, `special_instructions`, `what_to_bring`), and `reminders_sent`, `ticket_reminders_sent` so a reminder is only sent once. The `_lat`/`_lng` columns are resolved server-side (`app/services/geocoding_service.py`'s `resolve_location()`) whenever the location is saved — from `_maps_url` when given (its own embedded coordinates win over a geocoded guess), otherwise by geocoding the location text. Best-effort, NULL when neither resolves (e.g. a hotel chain whose name doesn't geocode to the right branch, and no Maps link set either) — and these columns feed the crew map's venue pins. |
| `event_days` | A **day** of a trip | `event_id` → `events` (cascade), `date`, `has_con` (false = travel or hotel-only day), `participants`. Unique per `(event_id, date)`. |
| `event_groups` | Series labels ("HDCC") | `name` is what `events.event_group_id` stores. |
| `hotel_rooms` | Rooms of a hotel trip | `event_id` → the parent `events` row, `name` (nullable, v2.50), `room_number` (nullable), `floor`, `capacity` (nullable), `instructions`, `occupants`. |

### Things people do on a trip

| Table | Purpose | Notes |
| --- | --- | --- |
| `rides` | Heen, Terug and Restaurant rides | `direction`, `driver`, `vehicle_type`, `departure_time`, `start_location`, `end_location`, `total_seats`, `passengers`, `parking_info`, `car_available`, `action_required`, `restaurant_drivers` (jsonb: cars with their own seats and passengers), `linked_event_id` (a day), `linked_meal_id`, `reminded_at` (when the departure message went out, v2.51). |
| `meals` | Planned activities (started as meals) | `category_id` (→ `meal_categories`), `meal_name`, `time`, `location` + `location_lat`/`location_lng` (resolved the same way as an event's, for the crew map), `maps_url` (an optional exact Google Maps link — its own coordinates win over geocoding `location` when given), `cost`, `transport_needed`, `participants`, `linked_event_id` (a day), `created_by`, and links and notes. |
| `meal_categories` | Kinds of activity | `name` (unique), `sort_order`, and four switches: `has_signup`, `has_cost`, `has_transport`, `is_meal`. Managed by admins; `meals.category_id` is `ON DELETE RESTRICT`. |
| `cosplays` | A character worn by a member | `user_name`, `character_name`, `series`, `notes`, `inspo_images` (max 3, enforced by the API), `linked_event_ids` (days). |
| `story_photos` | Photos and videos in a day's story | `event_day_id`, `uploaded_by` (a name), `image_url` (the original, or the video), `seq` (global, increasing). `poster_url` (a video's still frame), `thumb_url` (480 px, for grids) and `preview_url` (1280 px, for the viewer, only for a big photo) are lighter WebP/JPEG files stored beside it; NULL until made. `taken_on` (date): NULL for a photo of the event day itself, else the day exactly one day before or after it that the photo was taken (shown as a day of its own in the trip's photo card; no event day is made for it). |
| `story_seen` | How far each member has watched a day | `(user_name, event_day_id)`, `last_seen_seq`. |

### Money

| Table | Purpose | Notes |
| --- | --- | --- |
| `expenses` | A bill someone paid | `paid_by`, `amount`, `currency`, `description`, `date`, `linked_event_id` (a day). |
| `expense_shares` | What each person owes on an expense | `expense_id`, `participant`, `amount`, `status` (`pending`, `claimed`, `confirmed`), `claimed_at`, `confirmed_at`, `settlement_id`. The payer's own share is created `confirmed`. |
| `settlements` | One payment between two members | `from_user_id` (pays), `to_user_id` (receives), `amount`, `currency`, `status` (`requested`, `claimed`, `confirmed`), `request_url`, `iban`, `account_name` (cleared on confirmation), `created_by`, timestamps. Keyed by profile id. A partial unique index allows one `requested` or `claimed` settlement per pair and currency. |
| `payments` | **Legacy.** The old per-expense payments | Not used by the app any more; the API for it is not mounted. |

### Content

| Table | Purpose | Notes |
| --- | --- | --- |
| `announcements` | Banner messages | `message`, `severity` (`info`, `warning`, `urgent`), `active`, `dismissible`, `notify_discord` |
| `changelog_entries` | Release notes shown in the app | `title`, `items`, `released_at` |

`calendar` was the old one-row-per-day event table. `events` and `event_days`
replaced it; it is dropped by migration v2.19.

## Relationships

```
profiles ───────────────┐ (by name, in arrays)      whitelist   (standalone)
   │ id                 │
   ├──< settlements (from_user_id, to_user_id)
   │
events ──< event_days ──< story_photos          (event_day_id)
   │           ▲  ▲  ▲
   │           │  │  └── expenses.linked_event_id ──< expense_shares >── settlements
   │           │  └───── meals.linked_event_id  ◄── rides.linked_meal_id
   │           └──────── rides.linked_event_id, cosplays.linked_event_ids[]
   └──< hotel_rooms (event_id)
```

## Migrations

Files in `db/migrations/`, run **by hand** in the Supabase SQL editor, in version
order. There is no migrations table, so nothing records what has run: see
[Checking what has been applied](#checking-what-has-been-applied). Each file
starts with a comment explaining what it does and, where it matters, *when* it
must run.

The file names are not perfectly tidy: `migration_v1.1.sql` is titled "v2.2"
inside, `migration_v1.4.sql` is titled "v1.5", and there is no v2.24. Go by file
order, not the number in the title.

| File | What it does |
| --- | --- |
| `migration_v1.1`, `v1.4`, `v1.5` | early fixes: `payments.splits` to jsonb, `profiles.created_at`, extra meal fields and event links, `rides.end_location` |
| `migration_v2.3` | `profiles.banner_position` |
| `migration_v2.4` | `calendar.multi_day_id` (superseded by v2.18) |
| `migration_v2.5` | `hotel_rooms` |
| `migration_v2.6` | `expenses`, `expense_shares` |
| `migration_v2.7` | event cover image |
| `migration_v2.8` | `announcements` |
| `migration_v2.9` | per-user Discord DM categories, ticket reminder tracking |
| `migration_v2.10` | hotel location for the quick-ride shortcuts |
| `migration_v2.11` | link expenses to an event |
| `migration_v2.12` | `changelog_entries` |
| `migration_v2.13` | strip the legacy `#0` from Discord usernames |
| `migration_v2.14` | Google login: whitelist by email |
| `migration_v2.15` | `profiles.show_greeting` |
| `migration_v2.16`, `v2.17` | rooms without a number, room capacity |
| `migration_v2.18`, `v2.18b_grants` | **`events` and `event_days`** (the trip model) and their grants |
| `migration_v2.19_drop_legacy_calendar` | repoint `expenses.linked_event_id` at `event_days`, drop `calendar` |
| `migration_v2.20_story_photos`, `v2.20b_story_grants` | `story_photos`, `story_seen` and their grants |
| `migration_v2.21_meal_created_by` | remember who created a meal |
| `migration_v2.22_lock_down_direct_access` | close direct database and storage access from browsers. Run **after** the release that moved uploads to the backend. |
| `migration_v2.23_login_hardening` | no automatic profiles on signup |
| `migration_v2.25_settlements` | `settlements`, `expense_shares.settlement_id` |
| `migration_v2.26_settlements_one_open_per_pair` | one open settlement per pair, enforced by an index |
| `migration_v2.27_drop_payment_refs` | drop the unused `payment_ref` columns. Run **after** the backend that no longer reads them is live. |
| `migration_v2.28_feedback` | `feedback` table (member feedback; `user_name` is NULL when anonymous). Run **before** the deploy. |
| `migration_v2.29_avatar_resync` | `profiles.avatar_synced_at`, so a stale or broken avatar is re-checked periodically instead of only once ever. **Run before the deploy** — `get_current_user`'s own profile lookup selects this column unconditionally, so its absence fails every login, not just the resync. |
| `migration_v2.30_custom_avatar` | `profiles.avatar_custom`, so a member's own uploaded avatar isn't overwritten by the resync above. **Run before the deploy** — same reason as v2.29: it's in the unconditional profile-lookup select, so its absence fails every login. |
| `migration_v2.31_push_subscriptions` | `push_subscriptions` table. Run **before** the deploy; also needs the `VAPID_*` env vars — see [deployment.md#web-push](deployment.md#web-push). |
| `migration_v2.32_event_type` | `events.event_type` (con/gathering/concert), backfilled from the old `is_party`. Safe to run any time — see its own header. |
| `migration_v2.33_venue_geocoding` | `events.location_lat/lng`, `events.hotel_location_lat/lng`, `meals.location_lat/lng`, `meals.maps_url` — venue pins for the crew map. **Run before the deploy** — the backend writes these columns on every event/meal save. |
| `migration_v2.34_venue_maps_url` | `events.location_maps_url`, `events.hotel_location_maps_url` — admin-set exact Maps links, for a venue (e.g. a hotel chain) whose address doesn't geocode reliably. **Run before the deploy**, same reason as v2.33. |
| `migration_v2.35_parking_spots` | `parking_spots` table — one pin per (trip, driver) for the crew map. **Run before the deploy**: setting a spot writes to this table, and it doesn't exist until this runs. |
| `migration_v2.49_ride_plan_pins` | `ride_plan_pins` table. Run before the deploy; only the planning page needs it (it answers 503 until then). |
| `migration_v2.48_receipts` | `expenses.receipt_url` and `receipt_items`. Run before the deploy, after v2.45: without it adding a receipt fails. |
| `migration_v2.51_ride_reminder` | `rides.reminded_at`, and the "Vertrek" notification for members who already chose some. Run before the deploy: without it no departure message is sent. |
| `migration_v2.52_meeting_points` | `meeting_points` and `meeting_answers` tables, and the "Verzamelpunt" notification. Run before the deploy: without it a meeting point cannot be saved. |
| `migration_v2.53_meeting_purpose` | `meeting_points.purpose`. Run before the deploy: without it a meeting point with a "waarvoor" cannot be saved. |
| `migration_v2.62_ride_cost_link_amount` | `ride_costs.link_amount`: the amount per person the driver's payment link was made for. Before or after the deploy; until it is run a link stays when that amount changes. |
| `migration_v2.61_close_ticket_poll` | `ticket_polls.status` may be `closed`. Before or after the deploy; until it is run "Poll sluiten" fails. |
| `migration_v2.60_ride_cost_paid` | `ride_costs.paid_names`: who the driver ticked off as paid. Before or after the deploy; until it is run ticking fails and nobody shows as paid. |
| `migration_v2.59_booking_and_ride_link` | `events.hotel_booking_name`, `ride_costs.payment_url` and `ride_costs.asked_at`. **Run before the deploy**: without it saving an event and asking for ride costs fail. |
| `migration_v2.58_impersonation_log` | `impersonation_log` table: what admins did while logged in as somebody else (the Logboek). Before or after the deploy; until it is run nothing is kept and the Logboek does not load. |
| `migration_v2.57_transport_answers` | `transport_answers` table: "Ik zoek een lift" / "Ik regel het zelf" under Vervoer. Before or after the deploy; until it is run, choosing one fails. |
| `migration_v2.56_ticket_marks` | `ticket_marks` table: what an admin says by hand about who has a ticket for an event (Admin > Tickets). Before or after the deploy; until it is run, marking fails and the list reads as empty. |
| `migration_v2.55_car_call_unsure` | `car_call_unsure` table: who pressed "Ik weet het nog niet" on the Discord car message. Before or after the deploy; until it is run the button answers that it cannot be used yet. |
| `migration_v2.54_car_on_profile` | `profiles.car_description` and `profiles.car_color`. Run before the deploy: without it a car cannot be saved on a profile. |
| `migration_v2.47_ride_time_unknown` | `rides.time_known`. Run before the deploy: without it registering a car without a time fails. |
| `migration_v2.46_ticket_poll_message` | `ticket_polls.discord_channel_id` and `discord_message_id`. Run before the deploy: without them votes cast in the app do not update the Discord message. |
| `migration_v2.45_open_expenses` | `expenses.open_split` and `expenses.payment_url`. Run before the deploy: without them those two options fail, ordinary expenses keep working. |
| `migration_v2.44_quiet_hours` | `profiles.quiet_hours_start` and `quiet_hours_end`. Safe to run any time: without them quiet hours cannot be saved (the app says so) and notifications go out as before. |
| `migration_v2.43_story_photo_days` | `story_photos.taken_on`. Safe to run any time: without it a photo of the day before or after an event is saved on its nearest event day instead. |
| `migration_v2.42_ticket_polls` | `ticket_polls` and `ticket_votes` tables. **Run before the deploy**: until then the ticket vote on the trip page answers 503 (nothing else is affected). |
| `migration_v2.41_story_thumbnails` | `story_photos.thumb_url` and `preview_url`. Safe to run any time: without them photos are saved without the lighter copies. After running it, make the copies for older photos with `python -m scripts.backfill_story_previews` (in `backend/`). |
| `migration_v2.40_story_video` | `story_photos.poster_url`, the still frame of a story video. Run before the deploy that lets members add videos; photos work without it. |
| `migration_v2.39_viewer` | `profiles.is_viewer` and `whitelist.viewer` (read-only members). Safe to leave unrun: without the columns nobody is read-only. Only setting the flag needs them. |
| `migration_v2.38_notify_own_trips` | `profiles.notify_own_trips_only`. Safe to run any time: the backend falls back to a query without it, treating everyone as on the default. |
| `migration_v2.37_ride_costs` | `ride_costs` table, and `rides.distance_km` / `distance_source` (the latter are unused now). **Run before the deploy**: entering an amount writes to the table (the overview itself answers 503 until then). |
| `migration_v2.36_meal_categories` | `meal_categories` table (Eten, Activiteit, Groepsfoto, Spel, Con, Concert) and `meals.category_id`, with every existing meal set to Eten. **Run before the deploy**: planning or editing an activity writes `category_id`. Reading works without it (the app falls back to the old behaviour). |
| `migration_cosplays`, `add_whitelist_emails`, `remove_trigger` | one-offs: the cosplays table, a bulk-add template for the whitelist, removal of the old profile trigger |
| `backfill_events_from_calendar.py`, `repoint_fks_to_new_events.py`, `calendar_id_mapping.json` | the one-time data move from `calendar` to `events`/`event_days` (kept for the record) |

**Writing a migration:** make it safe to run twice (`IF NOT EXISTS`,
`IF EXISTS`), grant `service_role` on any new table or sequence, enable RLS,
say in the header when it must run relative to the deploy, and add a line to the
table above and to [TODO.md](../TODO.md) until it has been run.

## Checking what has been applied

Run in the SQL editor:

| Migration | Applied when |
| --- | --- |
| v2.18 | `select to_regclass('public.event_days')` is not null |
| v2.19 | `select to_regclass('public.calendar')` is **null** |
| v2.20 | `select to_regclass('public.story_photos')` is not null |
| v2.25 | `select to_regclass('public.settlements')` is not null |
| v2.26 | `select 1 from pg_indexes where indexname = 'settlements_one_open_per_pair_idx'` returns a row |
| v2.27 | `select 1 from information_schema.columns where table_name = 'settlements' and column_name = 'payment_ref'` returns **no** row |
| v2.28 | `select to_regclass('public.feedback')` is not null |
| v2.29 | `select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'avatar_synced_at'` returns a row |
| v2.30 | `select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'avatar_custom'` returns a row |
| v2.31 | `select to_regclass('public.push_subscriptions')` is not null |
| v2.32 | `select 1 from information_schema.columns where table_name = 'events' and column_name = 'event_type'` returns a row |
| v2.33 | `select 1 from information_schema.columns where table_name = 'meals' and column_name = 'maps_url'` returns a row |
| v2.34 | `select 1 from information_schema.columns where table_name = 'events' and column_name = 'location_maps_url'` returns a row |
| v2.35 | `select to_regclass('public.parking_spots')` is not null |
| v2.36 | `select to_regclass('public.meal_categories')` is not null |
| v2.37 | `select to_regclass('public.ride_costs')` is not null |
| v2.38 | `select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'notify_own_trips_only'` returns a row |
| v2.39 | `select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'is_viewer'` returns a row |
| v2.40 | `select 1 from information_schema.columns where table_name = 'story_photos' and column_name = 'poster_url'` returns a row |
| v2.41 | `select 1 from information_schema.columns where table_name = 'story_photos' and column_name = 'thumb_url'` returns a row |
| v2.42 | `select to_regclass('public.ticket_polls')` is not null |
| v2.43 | `select 1 from information_schema.columns where table_name = 'story_photos' and column_name = 'taken_on'` returns a row |
| v2.44 | `select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'quiet_hours_start'` returns a row |
| v2.45 | `select 1 from information_schema.columns where table_name = 'expenses' and column_name = 'open_split'` returns a row |
| v2.49 | `select to_regclass('public.ride_plan_pins')` is not null |
| v2.48 | `select 1 from information_schema.columns where table_name = 'expenses' and column_name = 'receipt_items'` returns a row |
| v2.47 | `select 1 from information_schema.columns where table_name = 'rides' and column_name = 'time_known'` returns a row |
| v2.51 | `select 1 from information_schema.columns where table_name = 'rides' and column_name = 'reminded_at'` returns a row |
| v2.52 | `select to_regclass('public.meeting_points')` is not null |
| v2.53 | `select 1 from information_schema.columns where table_name = 'meeting_points' and column_name = 'purpose'` returns a row |
| v2.54 | `select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'car_color'` returns a row |
| v2.55 | `select to_regclass('public.car_call_unsure')` is not null |
| v2.62 | `select 1 from information_schema.columns where table_name = 'ride_costs' and column_name = 'link_amount'` returns a row |
| v2.61 | `select pg_get_constraintdef(oid) from pg_constraint where conname = 'ticket_polls_status_check'` mentions `closed` |
| v2.60 | `select 1 from information_schema.columns where table_name = 'ride_costs' and column_name = 'paid_names'` returns a row |
| v2.59 | `select 1 from information_schema.columns where table_name = 'events' and column_name = 'hotel_booking_name'` returns a row |
| v2.58 | `select to_regclass('public.impersonation_log')` is not null |
| v2.57 | `select to_regclass('public.transport_answers')` is not null |
| v2.56 | `select to_regclass('public.ticket_marks')` is not null |
| v2.46 | `select 1 from information_schema.columns where table_name = 'ticket_polls' and column_name = 'discord_message_id'` returns a row |

`db/check_schema.py` compares `db/schema.sql` with the live database, but
`schema.sql` is out of date (see below), so it reports differences that are not
real.

## A fresh database

`db/schema.sql` only describes the early tables (`profiles`, `rides`, `meals`,
`payments`, `calendar`, `badges`, `event_groups`, `announcements`). It does **not**
contain `events`, `event_days`, expenses, settlements, cosplays, stories or
changelog, and the migrations assume the older shape, so "schema plus all
migrations" does not run cleanly on a new project.

Until `schema.sql` is regenerated (it is on the [TODO](../TODO.md)), the reliable
ways to get a new database are:

1. **Copy the live schema:** `pg_dump --schema-only` from the running project's
   database (Supabase → Settings → Database → connection string), and apply it to
   the new project. Then add the whitelist entries.
2. Or write the current shape by hand from the [Tables](#tables) above.

Either way, afterwards: create the storage buckets if you still use them, enable
Discord and Google in Supabase Auth with the redirect URLs of your app, and add the
first admin (a `profiles` row with `is_admin = true` and your `discord_id`, or a
whitelist entry plus a manual update after your first login).

## Storage

- **MinIO** (`cdn.ankerd.org`, bucket `story-photos`): every image uploaded since the
  move to MinIO. Folder layout in [minio-setup.md](minio-setup.md).
- **Supabase Storage** (buckets `event-covers`, `badges`, `banners`): images uploaded
  before then. Still served; nothing new is written there, and browsers can no longer
  write to them (v2.22).
