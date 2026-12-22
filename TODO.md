# TODO

The living backlog: what has to happen before the next deploy, what would make
the app safer, and what would make it better. Finished items are deleted, not
ticked off — `CHANGELOG.md` and git history are the record.

- [Before the next deploy](#before-the-next-deploy)
- [Security](#security)
- [Product ideas](#product-ideas)
- [Technical debt](#technical-debt)

---

## Before the next deploy

Open items before or around the next deploy. New migrations go here until they are run, in
the order they must be run, with the Supabase SQL editor; see
[docs/deployment.md](docs/deployment.md#database-migrations) for how to check what has already
been applied. (Migrations v2.19 (apart from its last line, below) and v2.25 up to v2.56 are done.)

- [ ] `db/migrations/migration_v2.57_transport_answers.sql` (branch `vervoer`): before or after the deploy.

- [ ] **When live gets the Discord buttons (polls and "who brings a car?")**, in this order:
      1. Invite the bot to the real server, with "View Channel" and "Send Messages" in the channel the polls go to.
      2. Live stack: set `DISCORD_PUBLIC_KEY` and `DISCORD_POLL_CHANNEL_ID` (the channel on the real server), and check
         `DISCORD_BOT_TOKEN` and `DISCORD_WEBHOOK_URL` are not the test ones. Deploy.
      3. Only then, in the Discord Developer Portal > General Information, set the Interactions Endpoint URL to
         `https://con.ankerd.org/api/discord/interactions`. Discord calls it when you save, so live has to be up.

      An application has one endpoint: from then on buttons posted by dev no longer reach dev. Give dev its own Discord
      application if it has to keep working ([docs/installation.md](docs/installation.md)).
- [ ] The old `calendar` table still exists: v2.19's two `ALTER TABLE` statements were run but
      not its last line, which drops it. Drop it (`DROP TABLE calendar;`) when you are sure nothing
      needs it, ideally after a backup.
- [ ] Try the new root `Dockerfile` and `docker-compose.yml` (docs/installation.md) once on a
      throwaway machine: they were written but never run.
- [ ] On the Portainer stacks: Node 20, `npm ci` and a health check on both, and the restart policy and
      `VAPID_*` variables on beta if it does not have them yet. See
      [docs/portainer-stacks.md](docs/portainer-stacks.md#still-worth-changing).

## Security

### Harden "Inloggen als gebruiker" (admin impersonation)

Today an admin can mint a 2-hour token for any non-admin profile
(`POST /api/admin/impersonate/{id}`). Only admins can use it, and nothing an
ordinary member does can reach it, so the risk is a hijacked admin account or a
leaked signing secret. What to change:

- [ ] **Mark impersonation tokens.** Add a claim with the real admin's id (for
      example `act`) so the backend can tell "an admin acting as Sam" from Sam.
      Today they are indistinguishable.
- [ ] **Refuse sensitive actions in a marked session:** creating, confirming or
      withdrawing settle-up requests (payment links and IBANs), renaming a
      profile, linking or unlinking a login, and every `/api/admin` endpoint.
      This closes the worst case: acting as someone who is owed money and
      sending their debtors a payment request that points at the attacker.
- [ ] **Audit log.** A table with admin, target, time and what was done, shown
      in the admin panel. Right now the only trace is one line in the server log,
      and everything done while impersonating is recorded as the target.
- [ ] **Shorter lifetime**, 30 minutes instead of 2 hours; there is no way to
      revoke a token before it expires.
- [ ] Optionally tell the impersonated member (Discord DM) when it happens.
- [ ] Turn on two-factor authentication on the Discord and Google accounts the
      admins log in with. That is the real protection against a hijacked admin.

### Other

- [ ] Restrict payment-request links further, or let an admin edit the allowed
      provider list without a deploy (today it is a constant in
      `backend/app/services/settle_up.py`).
- [ ] Rate-limit the expensive read endpoints separately (`/api/admin/cdn` lists
      the whole bucket on every call).

## Product ideas

- [ ] **Con programme** (from the 2026-12 design review, put off for now): panels, photoshoots and cosplay plans per
      event, and who is going with you to each.
- [ ] **WhatsApp button** next to the call button on a profile (`wa.me/<number>`), so a driver is one tap away.
- [ ] **Personal packing list** per event, useful for cosplayers. Today there is only the organiser's "Wat meenemen" text.
- [ ] **Google Calendar sync.** Push events, rides and meals to a member's own
      calendar and keep them in step. Today there is a read-only `.ics`
      subscription feed (Agenda → Abonneren). Needs OAuth and a sync strategy.
- [ ] **Automatic expense import** from a bank or payment app, optional per
      member. Needs research first.
- [ ] A monitor check that hits `/api/health` (a few bytes) instead of the home
      page, so the status page reflects the app rather than the page weight.

## Technical debt

- [ ] `db/schema.sql` is out of date: it stops at the early tables and does not
      know `events`, `event_days`, expenses, settlements, stories or cosplays. Regenerate
      it from the live database (`pg_dump --schema-only`). Until then a fresh
      project means `schema.sql` plus every migration in order, which does not
      run cleanly. See [docs/database.md](docs/database.md#a-fresh-database).
- [ ] Withdrawing a settlement puts its shares back to "pending", which also
      clears an earlier per-share "claimed". Harmless, but lossy.
- [ ] Migration file names are inconsistent (`migration_v1.1.sql` is titled v2.2
      inside, there is no v2.24). Rename or index them; see the table in
      [docs/database.md](docs/database.md#migrations).
- [ ] Revoke the legacy JWT secret in Supabase (Project Settings → JWT Keys), so it can no longer forge anything.
      The app no longer needs it for logins or for "log in as". It still seeds the calendar link: before removing
      `SUPABASE_JWT_SECRET`, set `CALENDAR_FEED_TOKEN` (to keep the current links, to the token in an existing one).
- [ ] Split the files that have grown large: `ProfilePage.tsx`, `TripTiles.tsx`, `EventEditDrawer.tsx`,
      `types/index.ts`, and what is left of `routers/admin.py` (events and users).
- [ ] Narrow the broad `except Exception` blocks (about 300). None of them is silent any more.
