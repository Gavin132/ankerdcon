# Security

How access is controlled, what protects it, and what to watch. The model in one
sentence: **the backend is the only thing that touches data, and it decides
everything itself.** See [architecture.md](architecture.md) for why.

- [Authentication](#authentication)
- [The whitelist](#the-whitelist)
- [Authorization](#authorization)
- [Log in as](#log-in-as)
- [Placeholders and merging](#placeholders-and-merging)
- [Requests and responses](#requests-and-responses)
- [Uploads](#uploads)
- [Money and links](#money-and-links)
- [Secrets](#secrets)
- [Known limits](#known-limits)

---

## Authentication

Members log in with **Discord** or **Google** through Supabase Auth and receive an
access token. Every API request carries it; the backend (`app/dependencies.py`,
`get_current_user`) then:

1. **Verifies the token locally** against the project's published signing key
   (ES256; RS256 also accepted), checking signature, audience, issuer and expiry.
   A token can never choose how it is checked: the key decides the algorithm, so
   the classic "switch the algorithm" tricks do nothing. Anything that cannot be
   checked locally (an unknown key, the key set unreachable) is checked by asking
   Supabase.
2. **Finds the profile** by the token's `sub`, which is the Supabase auth user id
   and is stable across linked providers.
3. **Otherwise resolves who this is from what Supabase verified during the login**
   (the Discord id, or the email for Google), never from anything a member can edit
   on their own profile. That is what stops a login from being used to take over
   someone else's account. It then applies the [whitelist](#the-whitelist).
4. Refuses deactivated profiles (403).

Once found, `discord_id`, `discord_username`, `email` and `avatar_url` are backfilled
when empty, never overwritten — except the avatar. The bot asks Discord for
the current picture every night (`services/avatar_refresh.py`), because the address of an old picture stops working
and Supabase only knows the one from the last login. That one is used when the login is newer than the last check
(`avatar_synced_at`). An uploaded picture (`avatar_custom`) is never replaced.

Failures that say nothing about the token (Supabase unreachable, a dropped
connection) are retried and end as **503**, not 401, so the app retries instead of
logging the member out.

## The whitelist

Access is **invite-only**. The `whitelist` table lists Discord ids and/or email
addresses that may log in; anyone else gets a 403 ("Geen toegang") even with a valid
Supabase account, because anyone can create one. Discord and Google are separate logins: a
member who signed up with one and then signs in with the other (with a different email) is not
linked to their profile and gets the "Geen toegang" screen, which for Google says to try Discord.
Only people who sign up with Google can link Discord (Instellingen), not the other way round.

- Manage it in **Beheer → Leden → Toegang**, or in SQL:
  `INSERT INTO whitelist (discord_id) VALUES ('123456789012345678');` or
  `INSERT INTO whitelist (email) VALUES ('name@example.com');` (emails are lowercased).
- A whitelisted first login creates the profile (and sends a welcome DM). Profiles are
  **only ever created by the backend**, never by a database trigger, because a trigger
  would skip the whitelist (migrations v2.23 and `remove_trigger.sql`).
- An admin can create a **stub profile** (a placeholder) ahead of time. It is only claimed by a Discord
  account that is on the whitelist with a matching id; otherwise the person gets a profile of their own and
  an admin merges the placeholder into it by hand ([below](#placeholders-and-merging)).
- Deactivating or deleting a member cuts off access at once, takes them (and their former names) off every ride, activity, trip day, hotel room and restaurant car, and sends them a DM. Deactivating leaves what is over as it was. The cars they were still going to drive are deleted, and who sat in them gets a message.
- Somebody with open money (to pay or to get, with a member who is still there) cannot be deleted (409), deactivating can. A deleted member's phones get no more pushes.
- An admin cannot take away their own admin rights, deactivate themselves or make themselves read-only.
- A newcomer never gets a name a deleted member left on an expense or ride: their debts would come with it. Only an admin can give it back, by creating the member under that name.
- Deactivating in bulk does the same as the switch in the edit sheet.

## Authorization

A 403 that means **this account may not use the app** (not on the whitelist, deactivated) carries the
header `X-Access: denied`; the frontend shows its "Geen toegang" screen only for that. Every other 403
("admins only", "not yours") is an ordinary error, and a failed database lookup while checking admin
rights answers 503, never 403.

Everything that is not "any signed-in member may do this" is a line in a router.

| Rule | Where | Meaning |
| --- | --- | --- |
| member | `get_current_user` | any whitelisted, active member. A **read-only member ("kijker", `profiles.is_viewer`)** gets a 403 (without `X-Access`) on every request that changes something, except their own account (preferences, onboarding, test notification, avatar, banner, Discord link, push subscribe, feedback) and marking a story seen (`_VIEWER_WRITABLE`). Enforced here for every route at once, with the flag looked up only for writes and remembered 30 s. An admin is never read-only. A database without the column is treated as "nobody is read-only". |
| admin | `get_admin_user` | additionally `profiles.is_admin`, read from the database (never from the token) |
| admin-only notifications | `ADMIN_ONLY_CATEGORIES` in `services/notification_service.py` | `feedback_submitted` and `new_user` ("Nieuwe gebruiker": a first login created a profile). A member who sends one of them in `notification_categories` (preferences or onboarding) gets a 403 `Deze melding is alleen voor admins.` (`_require_admin_for_categories`), and the choice is checked again when sending: `broadcast_category_dm` skips an inactive profile and one that is no longer an admin, so a demoted admin stops receiving it. The frontend only hides the row (`adminOnly`). |
| hotel rooms | `routers/calendar.py` | any member (not a read-only one) creates, edits (number, floor, notes, capacity and who sleeps in it) and signs people up or off; only an admin deletes a room. Names put in a room must be members and the room may not exceed its capacity. A person sleeps in one room of a hotel: putting someone in a room moves them out of the others (`services/hotel_rooms.py`), under all the names they go by. |
| acting for someone | `act_as` / `act_for_anyone` | sign-ups (meals, seats, trip days, hotel rooms) may name anyone; for a trip that is over, someone else's trip day only an admin (`require_admin_for_finished_trip`); `paid_by`, location pings and cosplays only yourself (admins anyone). See [acting-for-others.md](acting-for-others.md). |
| creator or admin | `require_owner_or_admin` | deleting things you made, claiming and confirming expense shares. "You" is the member's current name, Discord username and former names (aliases), minus any name another profile goes by (`_own_names`), because rows keep the name they were made under. Story photos use the same names but stay owner-only (`is_own_name`). |
| involved party | in the router | a settlement can be confirmed by its receiver, withdrawn by either side |

The frontend mirrors these rules (`useActingPermissions`, and `useMyNames().isMine` for ownership, built from `ownNames` in
`utils/people.ts`) so it does not offer what would be refused. That is a convenience; the backend is what enforces them.

## Log in as

**Beheer → Leden**, open a member, **Inloggen als** (`POST /api/admin/impersonate/{id}`) lets an admin
use the app as another member, mainly for guest profiles that have no login.

- Admin only. It refuses deactivated profiles and **other admins**.
- The backend mints a token for that profile (`sub` = the profile id), signed **HS256**
  with the server's own key (`core/impersonation.py`: derived from `IMPERSONATION_SECRET`, or from the service key when that is empty), valid **30 minutes**, and refused (401) as soon as the admin behind it is no longer an admin. The frontend shows a banner while
  it is active and clears its cached data on entering and leaving.
- The token names the admin behind it (`act`). Every use, and every change made with it, is written to the server log
  with the admin and the member ("Impersonation: admin … as …: POST /api/…"). The logins and the changes that went
  through are also kept in `impersonation_log` (v2.58, `services/impersonation_log.py`) and shown to all admins under
  **Inloggen als gebruiker → Logboek**. A record that cannot be written never stops the request.
- What only the member may decide is refused (403) for such a token (`_THEIR_OWN` in `core/impersonation.py`, checked in
  `get_current_user`, so for every route): settle-up requests and confirming or claiming payments, their name, linking or
  unlinking Discord, their data export, asking to be deleted, push (the admin's own phone would get the member's
  messages), and everything under `/api/admin`.

What this is **not** protected against, and what is planned, is in
[TODO.md](../TODO.md#harden-inloggen-als-gebruiker-admin-impersonation):

- the member does not see that an admin did something: it is stored under the member's name, and only the Logboek
  and the server log know;
- a token cannot be revoked before it expires.

The risk is therefore a **hijacked admin account** or a **leaked secret**, not anything an
ordinary member can do. Protect the admins' Discord and Google accounts with two-factor
authentication and keep the secret out of screenshots and chat.

## Placeholders and merging

A **placeholder** is a profile nobody has ever logged in to: an admin made it (Beheer > Leden > Nieuwe gebruiker) so
the person can already be put on rides, meals and expenses. There is deliberately **no self-claim**: a member who logs in
for the first time gets a new profile (the one exception is the automatic claim of a stub whose name equals the Discord
username, see [The whitelist](#the-whitelist)), and an admin merges the placeholder into it by hand. An admin can also type the person's Discord ID on a placeholder, at creation or later
(never on a profile somebody has logged in to, and never one another profile has): the first Discord login with that ID is
then that profile, and nothing needs merging. So that the admin
knows when there is a profile to merge, admins can switch on the "Nieuwe gebruiker" notification (off by default, admins
only, see [Authorization](#authorization)): a profile *created* by a first login tells those admins once, from a background
thread that can never fail the login. Claiming a stub and an admin adding a profile by hand do not.

- **What counts as a placeholder** is one function, `is_placeholder` in `backend/app/services/profile_merge.py`: no `email`,
  no `discord_username` and no `avatar_url`, which is what every login fills in. `is_first_login` is not used because "log
  in as" clears it for a guest, and `discord_id` is not used because an admin may type one in ahead of time. The admin and
  member user lists carry it as `is_placeholder`.
- **`POST /admin/users/{id}/merge`** (`get_admin_user`, enforced in the router): the source must be a placeholder, the target a
  real, active member, and they must differ. `dry_run` (the default) only counts. The real merge is written to the server log
  as a `WARNING` (admin, both profiles, counts), like "log in as" and CDN deletes.
- **What it touches.** By id: `settlements` (`from_user_id`, `to_user_id`, `created_by`). By name (the placeholder's name and
  its aliases): `rides` (`driver`, `passengers`, the cars in `restaurant_drivers`), `meals` (`participants`, `created_by`),
  `event_days.participants`, `hotel_rooms.occupants`, `expenses.paid_by`, `expense_shares.participant`, `cosplays.user_name`,
  `story_photos.uploaded_by`, `story_seen.user_name`, `ride_costs.driver`, `parking_spots` (`driver`, `placed_by`), `meeting_points.created_by`, `meeting_answers.user_name`, `ticket_votes.voter` (one vote per ticket vote: the
  placeholder's is dropped when the member voted too), `ticket_polls.buyer`,
  `feedback.user_name`, `push_subscriptions.user_name`. On the member's profile: `badge_ids` gain the placeholder's, and
  `aliases` gain its names. A `discord_id` typed on the placeholder moves to a member who has none, so the Discord
  buttons keep finding them; that Discord account can then log in as this member. Tables from a later migration that has
  not been run are skipped.
- **Never twice.** In a name list the placeholder's name is replaced by the member's, or just removed when the member is on it
  already (under their name or an alias). Two restaurant cars of the same person become one. One row per (trip, driver) in
  `ride_costs` and `parking_spots` and per day in `story_seen` is kept for the member; the placeholder's duplicate is
  dropped (`story_seen` keeps the furthest). Two shares of the member in one expense are added up when they are in the same
  state, otherwise both stay.
- **Money.** A settlement between the two is dropped (it would be a payment to oneself) and the expense shares it held are
  freed. A share the member would now owe themselves is marked paid. Other settlements move to the member; if the
  placeholder and the member both have an *open* settlement with the same person in the same currency the merge is
  refused (409), because the database allows one open settlement per pair.
- **No transaction, so the order is the safety.** Supabase's REST client has none. Every step is a rename "placeholder name
  to member name" (idempotent), lists are changed with `update_list` (compare-and-swap, so a sign-up at the same moment is
  kept), the placeholder is deleted only after all of that (a profile delete cascades to its settlements), and its name
  becomes an alias only after it is deleted (an alias another profile still has is rejected elsewhere). A failure halfway
  answers 503 and the placeholder is still there: run the merge again and it carries on.
- **Not touched, on purpose:** `announcements.created_by` and `changelog_entries.created_by` (admin-written; a placeholder
  never logged in so it cannot have written them), the `whitelist`, and the placeholder's own fields (phone, bio, colour):
  the member keeps theirs. The same goes for a `discord_id` the member already has.

## Requests and responses

`app/core/security.py`, wired in `main.py`:

- **Security headers** on every response: `nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy`, `Permissions-Policy` (camera, microphone and payment off,
  geolocation only for the app), HSTS. The app gets a tight
  **Content-Security-Policy** (scripts only from the app itself plus one hashed inline
  handler for the font loader; images over https; connections to the app, Supabase,
  Open-Meteo and Nominatim; frames only for Google Maps). The API's CSP forbids
  everything. **If you change the inline `onload` in `frontend/index.html`, the hash in
  `_app_csp` must change with it**, or the fonts stop loading.
- **CORS** only for `CORS_ORIGINS`.
- **Rate limiting** per client IP (600 a minute, writes a quarter of that, and 60 for reads that go through the whole
  photo bucket or build a zip: `_HEAVY_PATH` in `core/security.py`). Behind
  Cloudflare and the proxy the real IP is taken from `cf-connecting-ip`, but only when
  the request really comes from the proxy's private address, otherwise anyone could send
  a made-up IP with each request.
- **Body size** at most 20 MB (90 MB for the admin quick upload only), and an upload
  must state its size up front.
- **Errors** are Dutch JSON; no traceback ever reaches a client.
- **API docs** are off unless `API_DOCS_ENABLED=true`.
- **Browsers cannot reach the database or storage directly** (v2.22): RLS on, no
  policies, no public write access to Supabase Storage.

## Uploads

Nothing is stored as it was sent. The browser compresses photos first, and the backend
(`app/core/uploads.py`) then:

- reads the body in chunks and aborts as soon as it is over the limit;
- decodes it to see what it really is (the `Content-Type` is only a claim) and rejects
  anything that is not JPG, PNG or WebP (banners also GIF; a story's HEIC photo is first turned into a JPG), with a pixel cap against
  decompression bombs;
- re-encodes stills **without metadata**, so the EXIF GPS position a phone puts in a photo
  never reaches other members (GIFs are only checked, since re-encoding would drop frames;
  a JPEG that carries no metadata is kept as is, so the app's own already compressed photos
  do not go through a second lossy pass);
- writes it to MinIO under a random name with short timeouts, in a worker thread.

**Quick upload (admin only).** Beheer → Opslag has an "Uploaden" button for putting an image
or video in the bucket to embed somewhere, under `uploads/<random>.<ext>`. Only what the
bytes really are is accepted: images (JPG, PNG, WebP, GIF, 10 MB) are re-encoded like
every other image; videos (MP4, MOV, WebM, 80 MB) cannot be re-encoded, so their file
header is checked instead (an MP4/MOV `ftyp` box with a video brand, or a WebM header)
and they are stored as they are with the matching content type. HTML, SVG, PDF and
anything else is refused, so a link to an upload can never run a script in a browser.
Video metadata (such as a GPS position) is not stripped.

Uploaded files are public to anyone who has the URL (the bucket allows `GetObject` only,
and not listing). Admins can review everything in **Beheer → Opslag**, and delete any file there
whoever uploaded it: the references to it (story photo, cosplay image, banner, event cover) are
cleared first and the delete is logged as a `WARNING`. A badge's own image cannot be deleted while
the badge uses it.

## Money and links

- A settle-up **payment link** must be `https` and point at Tikkie, bunq, PayPal,
  Revolut, Klarna or one of the big Dutch banks, matched on the real host
  (`tikkie.me@evil.example` and `tikkie.me.evil.example` are refused). The list is
  `PAYMENT_LINK_DOMAINS` in `app/services/settle_up.py`. The payer sees the provider and
  domain before opening it, and it opens in a new tab with `noopener`. A backslash, an `@`, a port or a control
  character in the address is refused, and the stored link is rebuilt from the parsed host, so what is checked
  is what is opened.
- **Server-side fetches** (a pasted Google Maps link is resolved by the backend) only go to the Google hosts in
  `_MAPS_HOSTS`, and every redirect hop is checked again. A push subscription endpoint must be `https` on a known
  push service (`PUSH_HOSTS` in `app/models/push.py`).
- A member who creates things that message others (a ride, an activity, a bill, a meeting point) has a budget of 15
  per 10 minutes (`app/core/throttle.py`, 429 after that), on top of the per-address rate limit. A request without a
  stated body size (chunked) is refused with 411.
- Bank details (link, IBAN, account name) are only returned to the two people in the
  settlement, are never stored on a profile, cannot be edited after creation, and are
  cleared on confirmation. Discord DMs about a payment never contain them: only a link to
  the app itself.
- IBANs are checksum-validated. Amounts are handled in whole cents.
- What is left is the trust in the group: a member could send a genuine Tikkie of their
  own. The amount is shown before paying.

## Secrets

| Secret | Lives in | Grants | If it leaks |
| --- | --- | --- | --- |
| `SUPABASE_SECRET_KEY` | backend env | full database access | rotate it in Supabase; whoever has it bypasses every rule |
| `SUPABASE_JWT_SECRET` | backend env | seeds the calendar feed link. The app itself trusts no login signed with it, but Supabase does until the legacy secret is revoked | revoke it in Supabase (Project Settings → JWT Keys) |
| `IMPERSONATION_SECRET` | backend env, optional | seeds the key for "log in as" tokens | anyone can forge a login to the app. Set a new value and redeploy. |
| `DISCORD_BOT_TOKEN`, `DISCORD_WEBHOOK_URL` | backend env | send DMs and channel posts as the bot | reset in the Discord developer portal |
| `MINIO_ACCESS_KEY` / `MINIO_SECRET_KEY` | backend env | read, write and list the bucket | recreate the key with `mc admin accesskey create` |
| MinIO root password | Portainer stack | administer MinIO itself | change it in the stack; then check that the app's key still works |
| `CALENDAR_FEED_TOKEN` | backend env | read access to the `.ics` feed | set a new value: every shared link stops working |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | frontend (public) | nothing on its own | it is meant to be public |

Never put the secret key or any other backend secret in `frontend/.env`, in a commit, or in
chat. `backend/.env` is git-ignored and `.dockerignore` keeps it out of the image.

## Known limits

- Impersonation and the audit trail: see [Log in as](#log-in-as).
- Members cannot sign other members up for things, on purpose. The alternative, and
  its cost (signing someone up without their consent), is described in
  [acting-for-others.md](acting-for-others.md).
- Story photos can only be deleted by their uploader, not by an admin, through the app.
- The rate limiter and reminder scheduler live in memory in the API process: run **one**
  backend per database.
- Uploaded files are reachable by URL without logging in. Treat a photo URL like a shared
  link.
