# Action plan for the open issues

Written 2026-12-10 from the 37 open GitHub issues. The causes below come from reading the code;
none has been reproduced yet. Sizes: **S** an hour or two, **M** about a day, **L** several days.
Delete this file when the plan is done.

## Status (2026-12-10)

**Built on `development`, not yet tried on a phone:** #74, #76, #77, #82, #83, #87, #88, #89, #90, #91, #92,
#93, #94, #95, #96, #97, #98, #99, #102, #103, #104, #105, #106, #107, #108, #109, #112.

**Needs setting up first:** migration v2.45 before deploying (#90, #109); the Discord public key, channel and
endpoint URL (#74).

**Partly:** #79 (confirmation, and logout is now this device only), #84 (vibration with messages), #85 (cache kept
a week).

**In progress elsewhere:** #75, #86 (own session). **After that:** #100.

**Left for later or open:** #101 (more context needed), #110.

**Nothing to build:** #78 (Android's own version number), #111 (already so on the server).

The tables below are the plan as first written.

## Start here: [#98](https://github.com/Gavin132/ankerdcon/issues/98), then 96, then 112

All three are small, members run into them, and the code points at a clear cause.

## Release 1: broken things (2.2.4)

| Order | Issue | What the code shows | Fix | Size |
| --- | --- | --- | --- | --- |
| 1 | #98 video upload fails | `stories.py` allows 80 MB for video, but `limit_body_size` in `core/security.py` stops every request over 20 MB except the admin quick upload. | Add the story upload route (it has an id in its path, so an exact-path lookup is not enough). Add a test. Show the server's message in the app. | S |
| 2 | #96 admin cannot confirm a claimed payment | The backend refuses (409) when the share is part of an open settlement, and `AdminBetalingenPage` replaces that explanation with "Bijwerken mislukt". Probably the cause. | Show the server's message. Then decide: may an admin override, or must the settlement be confirmed under Afrekenen? | S |
| 3 | #112 false "Nieuwe versie" banner | The build id contains `Date.now()` (`vite.config.ts`), so every rebuild of the same code looks new. On a first visit, `clients.claim()` sets a controller before the check in `useServiceWorker` runs. | Derive the id from the contents or the commit. Remember whether there was a controller at registration. | S |
| 4 | #86 white page | Same service worker. 2.2.3 added a repair; the issue was opened after that release. | Test on Android after #112, then decide. | M |
| 5 | #79 random logouts | Unknown. A failed token refresh that is not seen as temporary signs the user out (`auth.store.ts`). A mis-tap on Uitloggen is also possible. | Add a logout confirmation, and record why a session ended. | S, then unknown |
| 6 | #75 video does not play | Looks tied to the phone or browser's video support. | Find out the format of a failing file first. | M |

## Release 2: payments (2.3)

| Order | Issue | Notes | Size |
| --- | --- | --- | --- |
| 1 | #89 edit and delete | Delete exists in the expense sheet; there is no way to edit (no route). Decide what happens to shares that are already claimed. | M |
| 2 | #97 confirm inside the request | Frontend only. | S |
| 3 | #91 +/- on the balance | Frontend only. | S |
| 4 | #90 payment link, #109 own amounts | Design together before building. Links must stay within `PAYMENT_LINK_DOMAINS`. Likely a migration. | L |

#110 (receipt scanning) builds on #109 and comes much later.

## Release 3: speed and feedback

| Issue | What the code shows | Fix | Size |
| --- | --- | --- | --- |
| #107 adding people is slow | Rides, meals and car groups send one request per person, one after another; a car group can take three per person. | One request that takes a list of names (the calendar already has a bulk route), with visible progress. | M |
| #95 no feedback on delete | | Remove the photo from the screen at once, restore it if the delete fails. | S |
| #85 event page jumps | | Show cached data while loading, and reserve space. | M |
| #101 upload counter | There is a percentage already, not "x van y". | Add the count. | S |

## Release 4: polish (pick a few per sitting)

| Issue | Size |
| --- | --- |
| #108 food icon next to "mee" | S |
| #77 onboarding text selectable | S |
| #76 swipe hint on desktop | S |
| #82 doubled notification text | S |
| #78 Android shows version 3 | S |
| #105 old transport type (check what stored data still uses it) | M |
| #102 open the right day in Vervoer | S |
| #83 "Geen meldingen" option; also the channel is not saved until Opslaan, although the screen says it is | S |
| #103 back gesture in admin CDN | S |
| #88 layout shift to admin | S |
| #104 zoom on installed app (it also removes an accessibility aid, and iPhones may ignore it) | S |

## Later: features

| Issue | Note | Size |
| --- | --- | --- |
| #106 remember car seats | Most asked-for convenience of this group. | M |
| #94 character limits | Backend first, then the forms. | M |
| #99 seek in video | | M |
| #92 old colour scheme | | M |
| #74 Discord polls | Needs a design: how the bot receives votes. | L |
| #100 motion photos | Needs research. | L |
| #84 haptics | Android only, as far as web apps go. | S |
| #93 Tikkie share target | Check on a phone whether Tikkie uses the system share menu. | M |
| #87 offline | First write down what must work offline. | L |

## Not code

- **#111**: the live stack already restarts the backend, so it can be closed. Beta may still need it
  ([portainer-stacks.md](portainer-stacks.md)).

## How to work through it

1. One branch of work at a time on `development`; one commit per issue, with `Fixes #nr` in the body so
   GitHub closes it when it reaches `main`.
2. A test for every bug fixed, then the checks in `CLAUDE.md`.
3. Try each release on beta, then open the pull request to `main`.
