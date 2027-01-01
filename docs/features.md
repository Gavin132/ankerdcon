# Features

What each part of the app does, the rules that are easy to miss, and where the
code is. Paths are relative to `frontend/src/` unless they start with `backend/`.

- [Navigation](#navigation)
- [Hub](#hub)
- [The trip page](#the-trip-page)
- [Transport](#transport)
- [Food](#food)
- [Hotel rooms](#hotel-rooms)
- [Cosplay](#cosplay)
- [Photos and stories](#photos-and-stories)
- [Finance](#finance)
- [Agenda](#agenda)
- [Crew and profiles](#crew-and-profiles)
- [Search](#search)
- [Notifications](#notifications)
- [Onboarding, settings and the changelog](#onboarding-settings-and-the-changelog)
- [Admin panel](#admin-panel)

---

## Navigation

Five places: **Hub · Event · Agenda · Financiën · Crew**. Phones get a bottom tab
bar (`components/layout/BottomNav.tsx`), tablets an icon rail, desktop a sidebar
with the next trip as a wristband (`Sidebar.tsx`). The top bar (`Header.tsx`)
carries the page name, search, the time-travel icon (admins) and the account
menu; a page can hand it an action with `HeaderAction` (the trip page's share
button). Detail pages (a ride, an activity, a profile, Instellingen) keep the tab bar and the sidebar, with a back
chevron in the same top bar and no house icon; the tab they belong to lights up (Event, or Crew for a profile).
Personal settings (notifications, Discord, theme, greeting) are under
**Instellingen** in the account menu.

**Going into an event must be seen.** The Hub's card and the event page's own ticket look alike, so two
things say the page changed. The top bar of an event page has a back arrow (`usePageHeader`, `store/pageHeader.store.ts`;
it goes back like the back gesture, or to the Agenda when the link was the first page of the session) and, from `sm` up, the
trip's name; a phone's bar is full of buttons, so there it only says "Event". And the page slides in from the right when you
open an event, in from the left when you leave one, and fades between the tabs (`AppShell.tsx`; enter-only, because an exit
animation moves the bottom nav; the browser's reduce-motion setting turns the sliding off). Moving from one trip to another keeps
its own slide.

**Event** opens the *current* trip. Old paths (`/transport`, `/food`, `/more`,
`/members`, …) redirect to their new homes, so bookmarks and shared links keep
working (`router.tsx`, `config/routes.ts` → `legacy`).

## Hub

`pages/HubPage.tsx`. While a trip you are on is under way, your day comes straight under the stories (`HubToday.tsx`,
the event page's "Vandaag" block with its two buttons first), above the trip card and as wide as it, and the shortcuts
card is left out. The first two weeks after a trip you were on, a card "… zit erop" (`AfterTripCard.tsx`, `justOver` in `utils/trips.ts`)
leads to its photos and its costs until you close it (kept on the device). Otherwise from the top (on a phone "Voor jou" comes after
the trip, then the two ride buttons, a meal today and the shortcuts; from `xl` the trip, the ride buttons and a meal
today are the left column and "Voor jou" with the shortcuts the right one):

- **Adding to a story** on a touch screen asks first: take a photo, record a video (the phone's own camera, an `<input capture>`) or pick
  from the gallery (`StorySource.tsx`). On a computer it goes straight to the files.
- **Story row**: an "add" tile and a ring per day with photos, unseen ones highlighted. It only shows
  once a day has photos or the trip is a day away; weeks before, it would be empty circles.
- **Upcoming trip ticket** (`components/hub/UpcomingEventCard.tsx`): the nearest
  trip with a countdown (days, or to the second with the setting below), its days and who is going. More than one upcoming trip becomes a
  carousel (`UpcomingEventsCarousel.tsx`, the shared `components/common/Carousel.tsx`: the browser's own scroll-snap, so the finger drags the row and a tap on a dot glides; the event page pages the same way): swipe it or use the dots (`Pager`; the arrows show from `md`).
  It never moves by itself. On a phone the row is as tall as the card in view; from `lg` up all cards are as tall as the
  tallest one, so paging does not move the dots or anything below.
- **Quick ride buttons** (`QuickRideTiles.tsx`, along the bottom of the nearest event's card, on an event day straight under today's plan; **today's meals**, `MealTodayCard.tsx`, is the
  shortcut card after it): offer or join a ride to/from the event or hotel. The
  direction and time are guessed from the clock (`utils/quickRide.ts`).
  One line above the two buttons ("Rit aanbieden", "Instappen") says where to and when ("Naar hotel · nu"). Both are always there: with nobody driving yet "Instappen" is where you say you are looking for a lift. It is the same day chips and Heen/Terug rows as the Vervoer sheet (`JoinRideModal.tsx` reuses
  `RideRow`). Where a new ride starts and ends is `defaultRideEnds` (`utils/rideLocations.ts`),
  shared with the Vervoer sheet: the venue on the event side and, on a hotel trip, the hotel on
  the other side except for the first Heen and the last Terug (those are from and to home). On a travel day (no con) the
  hotel takes the venue's place: Heen goes to the hotel, Terug leaves from it. The two buttons only show for an event you
  are signed up for.
- **Mijn ticket shortcut** (`TicketShortcutCard.tsx`): one tap to the current trip's ticket
  in a sheet over the Hub (only the member's own ticket, not the ticket vote: `TicketSheet` with `mineOnly`), reading
  straight from the same on-device store as the event page's tile — its text changes depending on whether you've
  saved one yet. It stays away for an event you are not going to, unless a ticket was saved. `?openTicket=1` on a trip page still opens the sheet once, a one-shot flag that is stripped, not a
  real deep link — there is nothing server-side for it to point at.
- **Voor jou** (`ForYouPanel.tsx`, `utils/actionItems.ts`): what is yours to
  arrange for the next event you are signed up for: a missing ride, no dinner yet, driving costs to fill in (from the
  last day), expenses to settle and payments to confirm; other people without a ride, or without a car to an activity, only when your car has room.
  Every line names the event or the activity it is about.
  Not signed up: just "Je bent nog niet aangemeld". Each item opens the place where you fix it. The Event tab opens the
  same event (one under way first), always on the page itself.
- **Location ping**: tell the group where you are (see [Crew](#crew-and-profiles)).

## The trip page

`pages/trip/`. One page per trip at `/trips/:tripId`; `tripId` is the trip's
`multi_day_id`, or the day id for a single-day event (`utils/trips.ts`).

- **On a phone, once you are signed up the ticket starts folded** to one line (`TripHeaderBar.tsx`: picture, title, date, how many go, and which days you go yourself, "Jij gaat: ma, di · Wijzigen");
  the arrow opens it in place, pushing the page down. **Instellingen › Weergave › Evenementkaart inklappen** (on by default,
  kept on the device) turns that off; from tablet width up it always starts open. Signing up or choosing days never folds it under your finger.
- **On the day itself** a block without a heading sits under the card (`TodayBlock.tsx`, `utils/today.ts`), when today is a day you
  signed up for: first "Ticket tonen" ("Ticket toevoegen" while none is saved) and "Locatie delen", then **Vandaag**: your rides, the meeting points and
  your activities in one list by time (an activity drops off three hours after it started). Your ride home on a later day has its own
  heading ("Morgen"). **Handig** has your room and where the cars you have been in are parked (a **P**, "Jouw auto staat hier"); with a car
  ride and no saved spot also a "Parkeerplek opslaan" row. On that day the Hub drops the greeting, and the ride buttons
  come before the event card.
- **Meeting points** (`Meetings.tsx`, `app/routers/meetings.py`) sit in that block: a time and a place for today,
  and optionally what it is for ("Waarvoor"), set by any member. The others signed up for that day get a "Verzamelpunt" message and answer "Ik kom" or "Ik ben
  later". It stays until half an hour after its time; whoever set it, or an admin, can remove it.
- **Ticket tonen** opens a saved ticket picture over the whole screen (`TicketViewer.tsx`) and keeps the screen on
  (`hooks/useWakeLock.ts`). A PDF opens in the phone's own viewer. The ticket never leaves the device.
- The **ticket** (`components/trip/TripTicket.tsx`) shows the trip, its days, who
  is going and a countdown. Tap a day to sign up or off. Somebody not on the trip yet gets an "Ik ga mee" button under
  the days (every day; untick the ones you skip) and a smaller countdown, so the question comes first; a day without
  the con has a "reisdag" tag. "Afmelden" for the whole event sits next to "Jij en 3 anderen".
- **Signing off frees nothing by itself**, so it is asked (`utils/signOff.ts` finds what is left, `hooks/useRelease.ts` asks and gives it up):
  seats in cars that have not left, the own car (its riders go to another car with room, as with "Rit verwijderen"), activities on those days, and
  the bed once no day of the trip is left. Signing off for an activity asks about the car to it. "Ongedaan maken" puts it all back, except
  when a car was taken away. For somebody else, only an admin is asked about their car. A title over 20
  characters keeps its own case. Tap the avatars to see
  everyone by name (`TripParticipants.tsx`); that list has the "Iemand aanmelden" button (it sits next to the text
  when nobody is on the trip yet). The tilted "Je gaat mee" stamp is only on a trip that is under way or over; before it,
  the checked day cards and "Jij en 3 anderen" say it. Under the title are flat chips (`InfoChip`, the same on the
  Hub): the place (a Maps link), the hotel and, when the event has a website, a globe chip that says "Website"
  (short on purpose, so the chips fit on a phone; the address is the tooltip and the screen-reader label via `siteLabel`; only http(s) links, opens in a new tab). The date is the small line above the title on all three cards.
- The line at the top of the ticket names what kind of trip it is: an admin can tag an event
  **Con**, **Gathering** or **Concert** (`events.event_type` — the pencil on the event in Beheer); untagged
  falls back to "Con" when the trip has con programming (`has_con`) or "Reis" otherwise. Shown
  the same way on the Hub's upcoming-trip card.
- A calendar button in the top bar, and "Andere evenementen" at the bottom, open a list of every
  trip to jump to another one (`TripSwitcher.tsx`); on a phone you can also swipe sideways to the
  next or previous trip. The trips are the slides of one **`Carousel`** (`components/common/Carousel.tsx`, the same row as the Hub and the
  Agenda): the next trip comes in beside the one leaving as the finger drags, and the URL follows once the swipe has settled; the
  switcher, going the other way round, glides the row to the trip. Only the trip in view and the two beside it are drawn
  (`TripOverviewPanel`), the rest are empty slides. A one-time pill (`SwipeHint.tsx`) points the swipe out
  the first time a device lands on a page it can actually swipe on, then never shows again (or
  the moment a real swipe happens, whichever comes first). Admins also get a clipboard icon that opens this event in Beheer (`TripManageLink.tsx`).
- Below it, in this order: **Nog doen** (`TripTodos.tsx`, `utils/tripTodos.ts`), what you still have to arrange yourself: a ticket to
  pick, a ride, a room. It is the only thing on the page with a warning colour. Then **Programma** (`TripProgram.tsx`,
  `utils/tripProgram.ts`): your own rides and every activity by the clock, per day, with the "+" that plans an activity; on the day
  itself only what is still to come and not already under Vandaag. Last one list with a **row** per part of the trip
  (`TripTile.tsx`, `TripTiles.tsx`): Vervoer, Hotel (hotel trips only), Info, Ticket, Weer, Cosplay (never for a concert), Kosten and
  Foto's (from the first event day on). A row is an icon, a name and the answer in one line, with your own answer first (your
  room, your part of the costs). The order is the same before and during the trip; afterwards photos and costs come first and the
  programme last. From `lg` the rows stand beside the programme. The grey "zonder rit" pill and "eten nog nergens mee" open the
  names (`MissingPeopleSheet`). Weer shows from ten days before, and Ticket only for a convention or when there is a vote or a
  ticket link. "Kosten" says how much of your own part is open; what you really have to pay, with what they owe you taken off,
  is Financiën's answer.
- **Wie moet nog wat** (admins, `OpenPointsSheet.tsx`, `utils/openPoints.ts`): everybody who still misses a ticket (on none of the
  ticket requests, or marked by hand), a ride there or back, a room or a payment, with a filter per kind. "Kopieer namen" copies
  who is ticked; "Herinner" sends each of them a personal message (Discord, or a push for who chose that) with only their own points
  (`POST /admin/trips/{trip}/remind`), after a confirmation, and says who cannot be reached. During the trip only the way home and money count,
  afterwards only money.
- Rows open as **sheets** over the page (`TripSheet.tsx`). Vervoer, Hotel, Foto's and
  Cosplay are routed with `?sheet=transport|rooms|photos|cosplay` so they can be linked;
  Weer, Info and "Activiteit toevoegen" open from local state.
- The **Event tab** goes back to the event you were looking at within the last hour (`store/lastTrip.ts`), else to the one that is up next.
- **Mijn ticket** (`TicketTile`/`TicketSheet` in `TripTiles.tsx`) lets a member save a photo or
  PDF of their own event ticket — kept entirely in this browser's IndexedDB
  (`utils/localTickets.ts`, `store/localTickets.store.ts`), never uploaded anywhere. Deliberately
  not in the shared photo bucket or the database: nobody else can see it, not other members and
  not admins, and there is nothing server-side to secure. The trade-off is the flip side of
  that — it doesn't sync to another device and a browser can clear it on its own, so it's a
  convenience, not a permanent archive. The list draws a small square copy of an image ticket (`makeTicketThumbnail`, made when it is
  saved, and once for tickets saved before that, a moment after the sheet has opened), never the original: a 44 px picture of a
  phone photo made the browser decode the whole file and the sheet stutter while it opened. Not the same "ticket" as an event's `ticket_url` (where
  to buy one) — that stays under Info.
- **Tickets on the bill**: the new-expense form offers "Tickets <trip> invullen" for each priced ticket vote of a trip that is not
  over (and of the linked one). Everyone who picked a ticket is filled in under "Handmatig" at that ticket's price, so it is
  one bill with different amounts and stays editable; "Weet ik nog niet" and who voted but is not signed up are left out and named (`TicketImport.tsx`,
  `utils/ticketShares.ts`). The buyer becomes "Betaald door" when you may pay in their name. "Bestelkosten" takes the
  fees of all the orders together and puts the same amount on everyone's ticket; cents that do not divide go to the payer.
- **Nog niet gekozen** in the Ticketkeuze sheet has, for admins and while the vote is open, "Herinneren": a personal message to who has not voted (`/admin/trips/{id}/remind` with `vote`).
- **A day added** to an event people already go to sends them a message (`event_day_added`); nobody is signed up for it by themselves.
- **Hotel** has "20 bedden voor 24 slapers · 4 te weinig" above the rooms (`bedsLine` in `utils/trips.ts`).
- **A closed vote** ("Poll beheren" > "Poll sluiten", status `closed`) is there to look at: the Ticketkeuze tab gets a lock, the sheet opens on Mijn ticket, the
  Discord message keeps its counts without buttons, and only an admin can still change a choice or open it again.
- **Kaartverkoop (the ticket vote)** (`TicketVote.tsx`, `hooks/useTicketPoll.ts`, `app/routers/ticket_polls.py`): what
  used to be a Discord poll. An admin opens it in the Tickets sheet with the ticket options (the event's own ticket types
  are filled in and can be changed: "Vr + za + zo", "Za + zo", "Alleen zaterdag", each with a price). Members pick one,
  or "Weet ik nog niet" (somebody who is not going just does not vote), and can change it or take it back ("Mijn stem intrekken") until the tickets are bought.
  Members ask around, so the sheet has a row "Kies voor iemand anders": choose a member and the choices and "Intrekken" are theirs, until "Terug naar mijn keuze". While the vote is open the
  Ticket row is labelled "Ticketkeuze", with a bar per ticket, and "Kies je ticket" is under Nog doen for whoever has not
  chosen; the sheet has the choices, and under them one row each for who has not voted yet, choosing for somebody else and, for admins,
  "Poll beheren": a view of its own with "Tickets en prijzen aanpassen" (votes stay; only who picked a ticket that changed gets a message), "Poll sluiten", "Tickets zijn gekocht" (pick the buyer and the
  ticket: one person buys for everyone) and "Poll verwijderen". After that nobody can vote, but the Ticketkeuze tab still shows the result: the row is
  a "Gekocht door Sam" line and the sheet says so. Money is not kept here: the buyer adds an expense in Financiën.
  People are counted once even when they voted under two names (`utils/ticketPoll.ts`, `groupPeople`).
  The "Wie gaan er mee" list (`TripParticipants.tsx`) shows each person's ticket next to their days: the ticket they
  voted for, "Ticket nog onbekend" for "Weet ik nog niet", and, while the vote is open, "Nog niet gestemd". The vote is
  only fetched when the list is opened, and a trip that is over does not show it.
- Multi-day trips get **day chips** to filter by day.

## Transport

`pages/trip/TripTransportTab.tsx`, `components/transport/`, `backend/app/routers/rides.py`.

- **Heen** (inbound), **Terug** (outbound) and **Restaurant** rides. A ride has a
  driver, seats, a departure time, a start and end location and optional parking
  info. Public transport has no seats.
- **Hoe kom je er? / Hoe ga je naar huis?** A member who is going and is in no car that way sees the question on top of
  Heen or Terug (with a hotel: Heen on the first day, Terug on the last; "Zoekt een lift" keeps to those days too): **Ik rijd** (opens the ride form), **Ik zoek een
  lift** or **Ik regel het zelf**. The last two are remembered per trip and direction (`transport_answers`), and tapping
  the answer again takes it back. Whoever asked for a lift and has no seat yet is named under "Zoekt een lift" (not you yourself: your button already says it, and not whoever said nothing); whoever arranges it
  themselves no longer counts as without a ride anywhere (tile, Hub, admin to-do list and car planning) and is not under Nog doen. Only your own answer can be set.
- **The Vervoer sheet** shows one day at a time, with three sections under each other:
  **Heen**, **Terug** and, when the trip has a meal, **Eten** (each a small label with its number of
  rides and, for Heen and Terug, its own "Rit aanbieden"; the people without a ride are named in those sections, not in a list of their own). On a multi-day trip day chips pick the
  day (an amber dot marks a day on which you have not said how you travel, or somebody asks for a lift). Each ride is a
  single row (time, driver, where from or to, seats free and the car's target); tap it for
  who rides along, the car and parking in one card, **Instappen** (also straight on the row) / **Uitstappen** (once the car has left, **Uitstappen** and taking
  others off stay possible, joining does not; the ride's page the same) and a link to the ride's
  own page. The parking info is what the driver typed; once the driver's car has a saved spot (the pin on the crew
  map) everybody except the driver sees "Geparkeerd op de kaart" (a link to the map) instead (`useParkedCar`,
  `utils/parkedCar.ts`; the spot drops away 2 hours after the way home leaves, like the pin). The ride's own page
  shows the saved spot and the parking info both, and an "Auto" card with the driver's car. **Your own ride is the blue row.**
  "Rit aanbieden" at the bottom is away while Heen or Terug asks how you travel: "Ik rijd" there is the same thing. The sheet opens on the day, and scrolls to the section, the
  Hub's "Rit aanbieden" and "Instappen" buttons would use (`utils/transportView.ts`, built on
  `planQuickRide`): Heen before the trip and in the morning, Terug from 13:00 (a concert: Heen in the afternoon, Terug from 21:00), Heen on
  tomorrow's day from 20:00, Terug on the last day once it's over, and Eten instead of Terug
  when the trip has no hotel and a meal still to come needs a ride. That is only the starting
  point; it never moves while the sheet is open.
- The driver counts as a passenger and takes one of the seats. Claiming and
  leaving a seat work for anyone, see [acting-for-others.md](acting-for-others.md).
- **"Rit aanbieden"** (next to the day chips, Heen and Terug only) is gone once you already
  drive that direction that day; the ride itself then offers **"Rit verwijderen"**. It asks
  to confirm and warns when others have joined. `DELETE /api/rides/{id}` is for the driver
  or an admin; the driver and an admin also have a bin and a pencil ("Rit wijzigen", `FillInRide.tsx`) at the top of the ride's own page.
- **Autoplanning** (Beheer > an event > Vervoer, `pages/admin/AdminPlanningPage.tsx`) is the admins' overview of the cars of a trip that is not over yet,
  in the order it is worked through: the counts, who has no seat yet, adding a car, the cars, the visitors and last the map. Per day and
  direction it counts the people who travel (Heen, "Komen aan": whoever arrives that day; Terug, "Vertrekken": whoever leaves
  that day, so a late arrival or early departure lands on the right day; without a hotel everybody there that day, both
  ways, `utils/planning.ts`), the cars at the event that day
  (a car is gone from the day after its driver goes home), the seats in the cars that drive that way that day, and who is in no
  car. A ride moves to the driver's own arrival or departure day when they are not there all trip. Picking the first day shows
  Heen, a later day Terug. The map
  (`PlanningMap.tsx`) holds a pin per car that an admin puts and drags (`ride_plan_pins`); members never see it. From the same page an admin removes a car (all of the driver's rides on the trip, there and back, after a confirm that names who loses a seat), puts somebody without a seat into a car (a choice
  of the cars with room), takes passengers out again, and registers a car, there and back without a time, for any profile
  (`RegisterCarFor.tsx`), also a placeholder: admins may name someone else as driver, see [acting-for-others.md](acting-for-others.md).
- **Admins can ask in Discord** (button above the rides, under Vervoer) who brings a car: a channel message with buttons for 2 to 7
  seats, one to take it back, and "Ik zoek een lift", "Ik regel het zelf" and "Ik weet het nog niet". The lift and own-transport
  answers are the ones of Vervoer, saved for the ways the clicker has no seat yet; the message counts who still looks for a lift, without names.
  A seats press registers or changes the clicker's car like the next item, nothing is stored about
  the message, and it counts the cars and seats per day, there and back, as of the last press in Discord.
- **"Snel aanmelden"** (the choice "Snel" of the "Rit aanbieden" form, while you drive nothing on the trip; "Met tijd en plek" is the ordinary form) asks only the seats and creates the rides on the days
  the driver is signed up for, all days when on none. With a hotel: Heen on the first of those days, Terug on the last.
  From "Ik rijd" under Heen or Terug it makes that way only, with a switch for the other one.
  Without one everybody drives home at night: Heen and Terug on each day (`utils/bringCar.ts`, and
  `services/discord_cars.py` for the Discord buttons, where pressing again adds rides that are missing). The rides have `time_known: false`: a clock instead of a time and "Tijd volgt" (for the driver "Vul tijd en plek in") and
  no notification is sent. Such a car is listed as "Auto van …". The driver fills in time and starting point on the ride
  itself and can change them later ("Rit wijzigen", also the number of seats, never below who is in the car, `PATCH /api/rides/{id}`). Everyone in the car, the
  driver too, gets a personal message when somebody else changes the time or place, deletes the ride or takes them out of it, in the app or in Beheer
  (`services/change_messages.py`; not a category, so it does not depend on the chosen notifications; nothing for
  a ride of an earlier day). A driver takes a passenger out with "Haal eruit" on the unfolded row.
- On a trip of several days the sheet starts with **your own rides**, there and back, whatever day is open; tapping one goes to its day. "Instappen" on the
  Hub asks the same question ("Hoe kom je er?") when you have no ride yet.
- **Restaurant rides** are created from a meal that needs transport and can have
  several cars, each with its own seats (`RestaurantRideGroup.tsx` in the Vervoer sheet, `RestaurantDetailActions.tsx` on the activity and ride page:
  your own place with one button, then the cars, then who has none; "Iemand indelen" is one sheet that puts somebody in a car, lets them
  drive or takes them out). Whoever starts driving leaves the car they were in, and a driver cannot ride along with somebody else (`routers/rides.py`). "Who has no car yet" is one
  function, `restaurantCarGaps` (`utils/restaurantCars.ts`), used by the Hub's Voor jou, the ride/meal page and the
  Vervoer sheet. It counts people, not names, so someone signed up under a rename or their Discord username is neither
  counted twice nor missed when they are in a car under another name.
- **Car loading advice** (Heen and Terug, per day): the driver sees on their own ride how full to leave so nobody is left
  behind ("doel: minstens 4 in de auto", then "doel gehaald"; the open ride says where the number comes from, `utils/carBalance.ts`).
  It counts everyone signed up for that day except who said "Ik regel het zelf" or goes by public transport, not only who
  pressed "Ik zoek een lift": few people do. Cars go in departure order; whatever an
  early car leaves without, the later ones have to take. With 11 people and three 5-seaters the first should take 3–4; if
  it leaves with 2 the second needs 4–5; if that one leaves with 4 the third has to be full.
  It is live advice and never blocks anyone: cars rarely leave on time, so nothing is locked in. Public transport and
  cars that left over two hours ago are left out.
- An open ride shows a countdown pill as departure nears; a ride stays
  visible for two hours after it leaves, then moves to the history
  (`utils/rides.ts` → `getRideStatus`).
- The vehicle icon comes from `rideVehicleIcon`: a train for public transport, a
  truck for one specific member (by profile id), otherwise a car, drawn smaller for
  4 seats or fewer.

## Activities (food, bowling, the group photo)

`components/food/`, `components/meal/`, `backend/app/routers/meals.py`. An activity has a
time, location, cost, dietary notes, links, whether it needs transport, and
participants. It started as the meal ("etentje"), so code, API and the `meals` table keep
that name; the app calls it an **activiteit**. Anyone can plan one for a trip
(`TripMealSheet.tsx`); only its creator or an admin can edit or delete it, both from the pencil on
its page (`MealEditSheet.tsx`; deleting asks first and also removes the ride to its restaurant,
which has no meaning without it). The
**Programma** on the event page lists them, and its "eten nog nergens mee" line opens the names of the
members who are not at any *meal* yet.
Whoever signed up gets a personal message when somebody else changes the time or place, or cancels it (`services/change_messages.py`).

- **Soort (category).** Each activity has a category (Eten, Activiteit, Groepsfoto, Spel,
  Con, Concert, ...) from the `meal_categories` table. Admins manage them under
  Beheer → Groepen en categorieën → Categorieën: add, rename, reorder (the top one is preselected) and
  delete (refused while activities still use it). The backend sends a category along with each
  activity (`Meal.category`), so no screen needs a second request, and an activity without one
  behaves as before (`FALLBACK_CATEGORY` in `utils/mealCategory.ts`).
- **What a category has**, as four switches: *Aanmelden* (the Aanmelden/Afmelden buttons and the
  list of who is going), *Prijs* (a price per person), *Vervoer* (the "Vervoer regelen" switch,
  and so a ride) and *Telt als eten* (dietary wishes, and "zonder etentje"). The create and edit
  sheets and the detail page show only what the category has. The group photo has none of them:
  just a time and a place.
- No maximum number of spots and no sign-up deadline, on purpose.
- **The page** (`MealDetailPage.tsx`) is the hero, the cars when it needs transport, and one "Details" card
  (`MealDetails.tsx`): the Route button, the map (only for a real address), parking, dietary wishes, notes, and the
  website and menu links.
- **Removing a car with people in it** opens `RemoveCarSheet` (the driver under Vervoer, an admin on the ride page, Ritten and
  Planning): per passenger another car the same way that day, already filled in with the emptiest first (`utils/rehome.ts`).
  `POST /rides/{id}/remove` moves them and deletes the ride in one step, and everyone gets a message.
- **Ben je later?** (`LateCard.tsx`) is on the ride page on the day itself and within six hours of leaving (so also at 23:50 for 00:30), for who is in the car: 5, 10, 15 or 30 minutes, sent
  to the others in that car. Nothing is kept.
- The Vervoer sheet's third section is called Activiteiten and lists every activity with a car.

**Who has no ride** (`tripGaps`, `utils/trips.ts`) follows the same rule: with a hotel a ride there on the first day and
back on the last is enough, without one every day somebody goes needs both.

## Hotel rooms

The sheet has two parts. **Het hotel**: the address, the name the hotel is booked under (`hotel_booking_name`, filled in with the
event) and the hotel's notes. **Kamers**: one list with your own room on top and the others by number (`roomsInOrder`), each saying
"vol" or how many beds are free, and as the last row who has no room yet.

`pages/trip/TripRoomsTab.tsx`, `backend/app/routers/calendar.py`. Rooms belong to
the trip's parent event. A room may exist before it has a number (hotels assign
numbers at check-in) and can have a capacity, so rooms can be created in bulk
("10 rooms of 2") and self-assignment stops when a room is full. "Kamer X" labels
elsewhere come from these assignments (`hooks/useTripRooms.ts`).

A room has a number and, apart from it, an optional name (`hotel_rooms.name`, migration v2.50). Without a number it is
headed by its name, or "Kamer van …". Leaving asks first. Only people who are there two days in a row count as without
a room.

Who may do what: every member sees the rooms, creates one (many at once is for admins), **edits any room**
(name, number, floor, notes, capacity and who sleeps in it, so they can put other members in or take them out)
and signs someone up or off ("Ik slaap hier", or "Verhuis mij hierheen" when they already have a room; "Haal mij uit deze kamer"). Only an admin deletes a room. A read-only member
(*kijker*) can do none of the writes. The names in a room have to be members, and a room cannot hold more people than
its capacity. The rule is written down once, above the hotel routes in `backend/app/routers/calendar.py`
(`update_hotel_room`); the sheet shows the pen to everyone who may use it and the bin to admins.

**A person sleeps in one room of a hotel.** Putting someone in a room (*Ik slaap hier*, the room form's *Bewoners*
list, a new room with people in it) **moves** them: they are taken out of every other room of the hotel in the same
request. One shared function does it for every route (`backend/app/services/hotel_rooms.py`), and the backend decides,
the sheet only shows it. Someone counts as one person under all their stored names (current name, Discord username,
former names), so moving "samdraws" also takes the member's other names out of the other rooms, and adding a member
who is in the room under another name adds nobody. A full room refuses (400) *before* anyone leaves their old one;
the order is add to the new room first, then remove from the old ones, so a failure in between can leave somebody in two
rooms for a while but never in none. The response says who moved (`moved`), and the sheet answers with a toast
("Sam is verplaatst van kamer 12 naar kamer 4."); the room form says near the picker who will be moved.

Rooms made before this rule can already hold somebody twice. Nothing is changed or migrated automatically: the Hotel
sheet marks that person's name in each of those rooms ("Ook in kamer 12") and shows admins and the person themselves a warning above the rooms ("Sam
staat in 2 kamers"). Picking a room for them again ("Ik slaap hier" or the form) takes them out of the other rooms
(`peopleInSeveralRooms` in `utils/rooms.ts`). The numbers on top and the *zonder kamer* list count people, so
a duplicate is counted once.

## Cosplay

`pages/trip/TripCosplayTab.tsx`, `components/cosplay/`, `backend/app/routers/cosplays.py`.
A cosplay is a character (and series) worn by a member on one or more days of a
trip, with **at most three** reference images (a link, or an upload). The sheet has
a list, a filter (person, day, sort), a detail view and one form to add or change a cosplay, all
inside one `TripSheet`. The wearer (or an admin) can change everything but who wears it. An image that cannot be uploaded is kept and retried while
the form is open; saving waits until nothing is queued.

## Photos and stories

`components/story/`, `backend/app/routers/stories.py`.

- An Android motion photo keeps its clip: the browser cuts it out of the original before compressing
  (`utils/motionPhoto.ts`), and the viewer shows an Afspelen button. A photo queued without reception is sent as a
  still. iPhone Live Photos reach the browser as a still only.
- The Foto's tile opens a sheet (`TripPhotosSheet.tsx`, `?sheet=photos`) with every photo of the trip in a grid per day; a
  tap opens the viewer at that photo, "Afspelen" plays the day.
- Anyone can add photos to a day, from the Hub, the trip ticket or the Foto's
  sheet. Each is compressed in the browser (max 2560 px, JPEG 88 %), checked by the
  backend and stored in MinIO.
- **HEIC photos** are taken too. Safari reads them and sends a JPG like any other photo; other browsers cannot, so
  they send the HEIC as it is (15 MB at most) and the backend stores it as an upright JPG of at most 2560 px without
  metadata (`app/core/heic.py`). Stories only: cosplay pictures, banners and avatars do not take HEIC.
- **Lighter copies, so it does not eat mobile data.** The original is up to 2560 px and easily a
  megabyte; a grid of nine would be ten megabytes for pictures shown 100 px wide. When a photo is
  uploaded the backend (`app/core/thumbnails.py`) also stores two WebP copies next to it: a **thumbnail**
  (480 px) for grids, the story ring and profiles, and, for a photo bigger than about 1500 px, a **preview**
  (1280 px) for the story viewer and the lightbox. A video's thumbnail is made from its still frame.
  The **original is never touched**: Download, the day's zip and Delen still use the full file. Which file
  goes where is decided in one place, `utils/storyMedia.ts` (`gridImage`, `fullImage`); photos added
  before this existed have no copies and show the original until the backfill has made theirs. Deleting a
  photo (yourself, or an admin on the CDN page) deletes its copies too, and the CDN page does not list them
  as files of their own. Needs migration v2.41 (without it photos are still taken, just without copies).
- **Every upload shows how far it is.** The API client (`lib/api/client.ts`) reports the progress of any request that carries a
  file to `store/uploadProgress.store.ts`, and `UploadProgress` (in `AppShell`) shows one thin bar across the top with "Uploaden… 63%" for
  the whole app, and "Verwerken…" once the file has arrived and the server is still storing it. Uploads under 150 KB are over before
  a bar could be read, so they show none. An event cover is also made small before it is sent (1600 px, the size the server keeps
  anyway; not a PNG or GIF), which is most of the difference on a slow connection. The server logs where a cover spends its time
  (`Stored a event-cover: ... processing ... storing`).
- **Several at once** (`hooks/useStoryPhotoPicker.ts`, shared by both entry points): up to
  30, uploaded one after the other, **oldest first by when they were taken**. The story shows
  upload order, so uploading in capture order is what sorts them. The date is the EXIF
  `DateTimeOriginal` (`utils/photoDate.ts`), read from the original because the canvas
  compression strips EXIF, with the file's `lastModified` as fallback for the order only. One toast sums up the
  batch; after a network failure the rest is queued without waiting out more timeouts.
- **A photo goes to the day it was taken** (`routePhotoDay`, `utils/storyDay.ts`, in `useStoryPhotoPicker`), not to the day
  the page or the Hub tile happens to point at. Only the EXIF date counts: a photo without one (a screenshot, a
  forward) and every video go to the day the upload started from, because their file date is when they were saved.
  Across every event: on an event day, that day (of whichever trip); exactly **one day before or after** an
  event, a day of its own in the trip's Foto's card, kept as a photo of the nearest event day with the date it was
  taken (`story_photos.taken_on`, migration v2.43; an event day is something people sign up for, so none is made for photos);
  further away, the nearest event day. Between two equally near days the earlier one wins. Those days beside an
  event are in `extra_days` of the summary, are opened with `?taken_on=` and have no ring and no "unseen"
  marker, so they are only in the event page's Foto's card, not in the Hub's rings, the recap or its totals. The toast
  says when photos went to another day than the one you were on.
- **Videos** (MP4, MOV, WebM, up to 80 MB) go in the same story. The phone makes a still frame of
  the video (`utils/videoPoster.ts`; a dark frame if the browser cannot decode it) and sends both;
  the server checks the bytes really are a video, stores the file as it came (except HEVC, below) and the frame next to it (`story_photos.poster_url`, migration v2.40). The frame is what
  grids, the story ring and profiles show, with a small play badge. In the viewer a video plays
  with sound when the browser allows it (otherwise muted, with a speaker button), its progress bar
  follows the video and the story moves on when it ends. A video is **not compressed**: over 80 MB it is
  refused at once (before anything is sent), over 25 MB it asks first ("Grote video": on mobile data
  it can take long and fail) through `askConfirm` / `ConfirmHost` (`store/confirm.store.ts`), and
  declining skips just that video. A video is not queued when the
  connection drops (too big to keep): it fails and can be added again. One that a device cannot
  decode (a phone's HEVC on a computer without the hardware or codec for it: an error, or sound with a picture of
  no width) shows its still frame and says so, and the story carries on; the file can still be downloaded.
- **HEVC videos are converted to H.264** (`core/transcode.py`, ffmpeg from the `imageio-ffmpeg` package), so they
  play on computers without HEVC. The upload is answered first; the conversion runs after it, one video at a time on
  two CPU threads. The copy (`<name>.h264.mp4`: upright, at most 1920 px, HDR toned down, metadata including GPS
  removed) replaces the original, which is deleted. Until then, and if it fails or the server restarts in between,
  the video stays as uploaded. Other formats are never re-encoded, and videos added before this existed stay HEVC.
- A **story** is the day's photos in upload order (`seq`). Each member's progress
  is stored per day (`story_seen`), so a ring shows "unseen" until you have
  watched to the newest photo.
- **A photo that can't be sent is queued**: it is saved in IndexedDB and sent
  automatically when the connection returns (`hooks/usePendingStoryUploads.ts`,
  `store/pendingStoryUploads.store.ts`), even after the app was closed. The upload
  button shows an amber badge with how many are waiting.
- Only the uploader can delete a photo (there is no admin override yet, see
  [TODO.md](../TODO.md)); anyone can download the original, or the whole day
  as one zip (the folder icon in the viewer), streamed while it is built.
- **Swipe down to close** the viewer, Instagram-style — the photo follows the
  finger and the background fades; a long or fast pull closes it, a short one
  springs back.
- **Profiles** list every photo a member has uploaded, newest first, with a chip
  per event and a full-screen viewer (`components/profile/UserPhotos.tsx`,
  `GET /api/stories/user/{id or name}`).

## Finance

`pages/FinancePage.tsx`, `components/finance/`, `backend/app/routers/expenses.py`,
`settlements.py`, `backend/app/services/settle_up.py`.

**Expenses.** One member pays a bill and splits it over people. The split has to
add up to the bill exactly, in whole cents (10 euro over three people is 3,34 +
3,33 + 3,33, the extra cent going to the payer). The payer's own share is settled
from the start. An expense can be linked to a trip, and the page can be filtered
per trip. The form shows the event at the top, pre-selects the one nearest to today and only offers events
from the last two months on. Under Deelnemers are quick choices: Alleen ik, Mijn auto, Mijn kamer, Iedereen (`utils/splitGroups.ts`).
The page starts with one sentence, "Je betaalt nog € 18,90 aan Sam en Alex", always over all events, as one payment covers them all; the
filters stand above the list of expenses, which is all they change. Coming from an event, its expenses are on top. "Uitgave toevoegen" sits under the balance on a phone and above the list from `xl`; the
page no longer shows a "paid per person" ranking.

**Ritkosten (what passengers owe the driver).** `RideCostsCard` on this page, backed by
`app/services/ride_costs.py` and `app/routers/ride_costs.py`. One simple rule, because it is how
friends settle it anyway: **everyone pays the driver of the first ride they took to the trip.**

1. A driver enters **one amount** for the whole trip: fuel, tolls, parking, everything.
2. It is shared **equally** by the driver and the people who went to the trip in their car. "The first ride
   to the trip" is a person's earliest **Heen** in the app. Someone with no Heen in the app (they came by
   train and were picked up later) pays the driver of the first ride they were a passenger in. Someone who
   drove their own Heen pays nobody.
3. **Switching cars later changes nothing**: whoever you rode with on Saturday or Sunday, you still owe only
   that one driver, one amount, however many rides there were. That is the point of the rule (earlier
   versions shared by distance per ride, which gave drivers long lists of tiny amounts).
4. The driver keeps what does not divide into whole cents, so the shares add up to the amount exactly. A
   driver nobody went with has nobody to ask and shows nothing; a Saturday-only driver is paid only by their
   own first-Heen group (they can enter a higher amount if that is unfair).
5. Rides that are not in the app do not count. It is an **overview, not a ledger**: the driver sees who owes
   what (with a copy button for the amount) and asks for it with **Geld vragen**: a message to who is ticked, with an
   optional payment link that passengers can also open from their own line. One link does for everybody because the
   shares are equal; another amount drops it. The driver ticks **Betaald** for who has paid (`ride_costs.paid_names`): they get no more messages and see it on their line. Nothing is
   booked, so it does not enter the balance or Afrekenen. Passengers see a line "Jij betaalt <driver>". A
   trip appears from its first day until 90 days after its last.

**Afrekenen (settle up).** Instead of paying back every share separately, two
members settle everything open between them in one payment:

1. All open shares between the pair are **netted** into one amount per currency.
2. The one who is owed asks for it by pasting a **payment-request link** (Tikkie,
   bunq, PayPal, Revolut, Klarna, or a big Dutch bank) and/or an **IBAN**, or the
   one who owes says "ik heb betaald". No request yet? "Vraag om een betaalverzoek" sends the other a message, once a day.
3. The other gets a Discord DM. The payer taps "Ik heb betaald"; the receiver
   confirms it arrived, which settles every covered share, or says it did not,
   which reopens them. Cash can be marked received straight away, and "ontvangen" can be taken back for 15 minutes.

Asking someone for money starts with the link already on the newest bill of yours they still owe on (`billLink` in
`utils/finance.ts`; not a Tikkie older than 14 days, which has run out), and it can be replaced.

A link can also be shared into the installed app from the phone's share menu (Android; `share_target` in the manifest).
The app asks what it belongs to; a new expense gets the amount and reason from the shared sentence
(`sharedPaymentDetails` in `components/finance/SharedLinkSheet.tsx`), with a note to check it is the whole bill.

Bank details are only visible to the two people involved, never stored on a
profile, and wiped when the payment is confirmed. Links outside the allowed
providers are refused, and the database allows one open settlement per pair.
While a share is inside a settlement it cannot be claimed, confirmed or deleted
by hand, by members or admins.

**Whose expenses.** The list shows only mine by default (the "Van mij / Van iedereen" switch at the top, before
the event chips): paid by me, with a share of mine, or a "Zelf" bill with money still unclaimed (on an event, only if I am on
it). Switching it off shows all (`?who=all`, `concernsMember` in `utils/expenses.ts`). It is a filter, not a
permission: every member can still see every expense.

**Adding an expense.** The split is a list of four ways, each with a line that says what it does: "Gelijk verdelen",
"Vast bedrag per persoon", "Per persoon invullen" and "Iedereen kiest zelf". For an event the people start as everyone
who goes (`tripPeople`), until somebody picks them by hand. The group pays in euros, so the currency is under "Meer"
(and shows next to the amount once it is not EUR). Filling in the ticket vote is under "Meer" too.

**Receipts.** The photo of the bill is the first thing in the form, as it fills in the rest: "Foto maken" opens the phone's own
camera (`capture`, only on a touch device), "Foto kiezen" the gallery. What was typed stays. With a photo there is one choice:
"Samen delen" (the photo is only kept with the expense) or "Ieder kiest zelf". Its lines, total, shop and date are read from it in
the server (`services/receipt_scan.py`, RapidOCR: PaddleOCR's models run by onnxruntime, `POST /expenses/receipt/scan`) and
turned into rows by `utils/receiptParse.ts`; the payer corrects them or types their own. The time is read but not stored, an
expense only has a date. Everyone ticks their own
lines (one person per line) and their share is the sum of them; what nobody ticks stays with the payer and is shown as
"Nog niet gekozen". A claimed line cannot be repriced or removed, and amounts cannot also be typed by hand.

## Agenda

`pages/CalendarPage.tsx`, `components/calendar/`.

- **Komend** lists the trips that are not over, by month, one row each (`UpcomingList.tsx`): date, place, how many go.
  A row opens the event page. "Ik ga mee" signs you up from the list; on a trip of several days that is every day, like on the event page, and a
  sheet to take a day off opens with it. The big card of a trip is on the Hub and the event page only.
- **Maand** looks back: days of past trips show their photos (grey when you did not
  go), and a past trip opens a look-back with who went and the rides and dinners.
- Past trips are collected as stubs per year.
- **Zet in je agenda** gives a private `.ics` link for a calendar app ("Link kopiëren" or open it in Google Calendar)
  (`GET /api/calendar/feed.ics?token=…`). Change `CALENDAR_FEED_TOKEN` to invalidate
  every shared link.

## Crew and profiles

`pages/CrewPage.tsx`, `pages/ProfilePage.tsx`, `components/crew/CrewMap.tsx`.

- **Crew** is the member directory plus **"Waar is iedereen"**: a Leaflet map of
  fresh location pings, plus — always, not only when someone's shared a position — the
  current trip's con location, hotel and each dinnerplan, as their own round pins (a
  glyph instead of an avatar). Pins within 20 m of each other share one marker, e.g. two
  dinnerplans at the same restaurant. On an event day the directory starts with who is there today.
- A **location ping** is a zone or text and, when you allow it, GPS coordinates,
  stored on the profile and considered fresh for two hours. Pings within 20 m of each
  other share a pin.
- A venue pin's coordinates come from `app/services/geocoding_service.py`'s `resolve_location()`,
  server-side, whenever the location is saved: a Google Maps link, if given, wins (its own
  coordinates are extracted directly from the resolved URL — the exact spot a member picked,
  not a guess from a name), otherwise the location text is geocoded via Nominatim/OpenStreetMap
  (the same free geocoder `LocationSearchInput.tsx` already uses). Best-effort throughout — no
  pin when neither resolves. A dinnerplan can carry its own Maps link (`maps_url`, set when
  planning it); the con location and hotel (the pencil on the event in Beheer) can too — useful for a venue
  whose name geocodes unreliably or not at all (e.g. a hotel chain resolving to the wrong city).
- **Parkeerplek**: where a driver's car is parked, as its own blue **P** pin — set from Crew ("Parkeerplek",
  next to "Locatie delen", offered on every day of an event you go to and on the day of your ride: for yourself, also without a ride, or
  anyone you share a ride with, either direction). Keyed by the driver's name, not a specific ride
  (`app/routers/parking.py`; one row per trip+driver, `UNIQUE (trip_id, driver)` — correcting it
  just updates the same row) — anyone on that driver's ride may set or correct it, it doesn't
  matter who actually taps the pin down. The popup resolves live, client-side, to whichever of
  that driver's Outbound rides is current (`CrewMap.tsx`): a departure time and a link to the ride
  once one's been planned, otherwise "Nog geen terugrit gepland." The pin itself lingers for 2
  hours after that ride's departure time, then drops off the map on its own. Nothing is deleted when that happens:
  the row stays (one per trip and driver) until somebody clears or replaces it, or an admin does under
  **Beheer > Alle lijsten > Parkeren**. Who sees a spot is decided by the backend: the driver, everyone on one of that driver's
  rides for the trip, and admins (`GET /parking/{trip_id}` filters), not the whole crew.
- **Beheer > Alle lijsten > Parkeren** (`pages/admin/AdminParkingPage.tsx`) shows every saved spot of every trip on one map and
  as a list (who placed it and when; faded when the car has already left), to check and fix them: drag a pin to move
  it, open it or use the bin to clear it; the select picks one event. The same page is under Vervoer > Parkeren of an event.
- A **profile** has an avatar (from Discord/Google, or a member's own upload — see below),
  banner (colour or image), name font and colour,
  pronouns, bio, badges, aliases (former names), phone number, a **car** (a description of at most 40 characters
  such as "Zwarte Opel Corsa" and a colour from the dots or one of their own; `car_description`, `car_color`, set
  under "Auto" on the profile page, shown with a colour dot on the profile card and on the page of a ride they drive)
  and, on the current trip, room. A name or alias belongs to one account only: the backend refuses (409) a nickname
  that is somebody else's name or nickname, ignoring case, spaces and letters that only look the same (`core/names.py`), so one nickname cannot be on two accounts. A name
  with rides, expenses or other data under it cannot be taken off either (409): what is stored under it would be nobody's. Others see a popup with a "Bekijk profiel" button
  (`components/common/UserProfilePopup.tsx`); it scrolls inside itself on small screens.
- Renaming keeps history: old data stays under the old name, which becomes an alias. A list that shows people
  (who goes, the avatars, the counts, who is missing a ride) therefore groups the names that belong to one member
  into one person (`utils/people.ts`: `groupPeople`, `tripPeople`), whichever name each day was signed up under;
  taking someone off a list still removes the names as stored.
- **Profile pictures stay small.** A custom avatar is cropped to 384 px (was 512) before upload, and every
  place that shows a Discord or Google picture asks for the size it needs (`avatarSrc()`, 64 to 256 px)
  instead of the provider's full-size file: a screen can show dozens of avatars at 24 to 40 px.
- **Profielfoto en banner**: a pencil badge on the avatar, and another on the banner itself
  (Profiel, own profile only; `prepareAvatarFile()` in `utils/imageCompression.ts` is the shared
  upload-prep logic) opens a picker — JPG/PNG/WebP (centre-cropped to a square client-side for
  the avatar, 3:1-cropped for the banner) or a small GIF (kept as-is so the animation survives;
  not cropped). The avatar upload replaces the Discord/Google one and is marked `avatar_custom`,
  which stops the periodic resync below from overwriting it. Deleting either is a small trash
  icon next to its pencil, not a text link. The same upload flow (`StepProfile.tsx`'s
  `ProfilePhotos`) is available during onboarding, saving immediately rather than waiting for
  onboarding to finish. The profile step of onboarding offers nicknames (optional; sending none keeps what an admin typed),
  pronouns, bio and name colour;
  more aliases and the banner colour are set on the profile page. The profile page saves itself: a text field when you
  leave it (the name only when it is valid), a colour, font or nickname at once, with "Opslaan…" / "Opgeslagen" under the
  photo. "Zo zien anderen je profiel" is an eye button in the top bar. Name colour, font and banner colour are folded
  under "Profiel aankleden" ("Aanpassen"). Another member's profile page shows what their popup shows: pronouns, room,
  phone, car and Discord name. The colour dots (`components/profile/ColorSwatch.tsx`), the font stacks and the banner
  style (`utils/profile.ts`) are shared with onboarding and the profile popup.
- **Avatars stay current on their own**: since a stored `avatar_url` was previously only ever
  filled in once and then frozen, a changed or since-broken Discord/Google picture could stay
  wrong (or a broken image) forever. It is now re-checked once a day per profile
  (`avatar_synced_at`) and replaced when it differs — skipped entirely for a custom upload.

## Search

`components/layout/GlobalSearch.tsx`. The magnifier in the top bar opens a search
over trips, rides, meals, cosplays, expenses and crew, and over the **parts of the event** itself ("Op het evenement": hotel, kamer 214,
parkeren, tickets; `utils/searchSections.ts`). Several words narrow the search, small words are ignored, and only when nothing is
found a second pass forgives a typo (`utils/textMatch.ts`). It filters the data the app already
holds in its query cache, so opening it makes no requests.

It also finds **actions** ("Acties": Locatie delen, Parkeerplek opslaan, Rit aanbieden,
Etentje plannen, Cosplay toevoegen, Foto's, Kosten en afrekenen, Instellingen, Meldingen), matched on the
label and on aliases such as "lift" or "diner" (`utils/searchActions.ts`, where a new one is
added). An action that belongs to a trip acts on the **current trip** (`currentTripId`, as the
Event tab does) and names it on the card; ride and meal creation are left out once that trip is
over. The card navigates with `location.state = { action }` and the target page opens its sheet
through `hooks/useRouteAction.ts` (Crew: ping, parking; the event page: addMeal, openTicket, openInfo). Rit aanmaken only opens the Vervoer
sheet, where the member picks Rit aanbieden themselves.

## Error screens

Every error screen (`ErrorFallback`, `ServerUnreachable`, `ForbiddenPage`, `NotFoundPage`) is one
`StatusScreen` (`components/common/StatusScreen.tsx`): the logo or an icon square, the title, what to do, the buttons,
then a joke, and the technical message and feedback form behind "Technische details". Together with
`public/boot-guard.js` they end with a random Dutch chemistry joke
(`constants/chemistryJokes.ts`). `boot-guard.js` is plain ES5 and keeps its own copy of the list.
The crash screen (`ErrorFallback`) also has "Vertel wat er gebeurde" (`CrashFeedback.tsx`): a bug report with
the page and the technical message appended. It calls the feedback service directly, without React Query or
the router, because that screen can replace the whole app. The other error screens do not have it, as they
appear when the server cannot be reached, the member is not signed in, or the app did not start.

## Notifications

`backend/app/services/`. Four things, all opt-in where they reach a person:

- a **shared webhook** post per new event, ride, expense or meal, reminder and ticket sale;
- **personal DMs or push** per category, chosen under Instellingen → Meldingen (and a step
  in onboarding): a member picks exactly one channel — Discord DM or "Pushmeldingen" on this
  device, never both — then checks what they want to hear about; the category list is the same
  either way. `NotificationChannelPicker` (`components/notifications/`) is that channel choice;
  it only offers a channel that's actually usable (Discord only if the profile has a linked
  account, push only where the browser supports it), and picking one turns the other off —
  selecting push unsubscribes Discord DMs (`allow_dm`) and vice versa. The channel is applied at once; the
  categories (a `Switch` row each, `NotificationCategoryRow`) are saved with "Opslaan" in the top bar, which stays
  grey until something changed;
- **Waarvoor** is grouped (Evenementen, Plannen, and for admins the feedback notification), with a
  quick choice on top: Alles, Alleen belangrijk (`IMPORTANT_CATEGORY_IDS`: new events, ticket sales, new expenses, the ticket poll and new
  activities, the departure and meeting point messages, not the reminders a day before or on the day itself),
  Alleen betalingen. **Stille uren** (`profiles.quiet_hours_start/end`, migration v2.44; `in_quiet_hours` in `notification_service.py`): between two hours (Dutch time,
  may run past midnight) a member gets no category DM or push, and a payment request still arrives. News is skipped (it is in the app); an event reminder or ticket sale is kept and sent when the quiet hours end, if that is the same day (`send_waiting`; kept in memory, so a restart loses it). **"Alleen mijn evenementen"**
  (`profiles.notify_own_trips_only`, on by default) limits new activities and new expenses to people who
  are going on that trip (everyone signed up for any of its days; for an expense also whoever shares in it);
  rides already only went to people on that day. Event and ticket-sale notifications stay for everyone
  who asked. **Testmelding** (`POST /users/me/test-notification`, 5 an hour) sends one message through the
  saved channel(s);
- **payment requests and confirmations**, the same way;
- **Vertrek** (`ride_reminder`): within the hour before a ride leaves, its driver and passengers get the time and
  pickup place, once per ride and again when the time changes. For a ride to an activity each car hears its own driver, and the ride moves along when the activity gets another time. Not for a car without a time;
- **Verzamelpunt** (`meeting_point`), when somebody sets one, to the others on that day;
- **Ticket poll** (`ticket_vote`), when an admin opens a ticket vote and when the tickets are bought; limited to the
  trip's people by "Alleen mijn evenementen";
- **Nieuwe gebruiker**, for admins only, see below;
- the in-app **announcement banner** (stacked urgent first, then warning, then info, newest first within each; `utils/announcements.ts`) and **changelog banner** (both admin-written).

### Nieuwe gebruiker (melding voor admins)

An admin merges a placeholder profile into the real member by hand (Beheer → Leden), and needs to know when there
is a new profile to merge. Under Instellingen → Meldingen → "Voor beheerders" an admin can switch on **Nieuwe gebruiker**:
a message "{naam} heeft voor het eerst ingelogd. Is dit iemand van een placeholder? Voeg samen via Beheer → Leden."
(a Discord DM with a link to Beheer → Leden when `APP_URL` is set, and/or a push that opens that page).

- **Off by default and admins only.** It is a notification category (`new_user`) like Nieuwe feedback: it sits in
  `profiles.notification_categories`, so there is no migration, and a profile starts without it. The row is not shown to
  members, and the backend refuses it from anyone who is not an admin (403, [security.md](security.md#authorization)).
- **Fires** when a profile is *created* by a first login, after a Discord or Google sign-in that was on the whitelist
  (`_create_profile` in `app/dependencies.py`). It does not fire when a login claims an existing stub profile
  (`_claim_stub_profile`), for a returning member, or when an admin adds a profile by hand.
- **Goes to** every active admin who switched it on, through their own channel choice (DM needs `allow_dm` and a linked
  Discord account, push needs a subscription), checked at send time: someone who stopped being an admin or was deactivated
  gets nothing even if they still carry the choice. Never to the new user.
- **Best effort:** sent from its own thread after the profile is saved, errors are logged and never reach the login. It is tied
  to the insert that created the profile, so a retried or simultaneous login announces once.

**Pushmeldingen**: per device, independent of Discord — the one channel available to a
Google-only member. Works on Android and desktop from the browser directly; on iOS it needs the
app added to the home screen first, same as every browser's web push (that row explains this
and stays disabled until then). Uses [VAPID](https://datatracker.ietf.org/doc/html/rfc8292), no
third-party service or cost. Its state in `NotificationChannelPicker` reflects the device's real
subscription (via `hooks/usePush.ts`), not a saved preference, so it's always right even after a
reinstall or a permission change made outside the app. See
[deployment.md#web-push](deployment.md#web-push) for server setup.

See [architecture.md](architecture.md#background-jobs-and-notifications) for the schedule.

## Read-only members (kijkers)

Someone who may look at the app but not take part: a parent, a partner, a friend who is not going. They
still go on the whitelist (tick **Alleen kijken** on the entry, and whoever logs in through it gets a
read-only account) or an admin switches **Alleen kijken** on a member under Leden (`profiles.is_viewer`).

- **The backend refuses every change** except their own account settings and marking a story seen
  (`get_current_user`, see [security.md](security.md#authorization)); an admin is never read-only.
- **The app does not offer what they cannot do**: an "Alleen kijken" chip in the top bar (`ViewerChip` in
  `Header.tsx`; `ViewerModeSync` switches the app to not sending), no sign-up or day buttons on a trip, no quick-ride tiles, no "Rit aanbieden" or
  "Instappen", no new activity, expense, cosplay, story photo, parking spot or location ping
  (`useIsViewer`). Anything left that does try to change something is not sent
  (`lib/viewerMode.ts`, mirroring the backend's list): it says why, once, and the screen's own
  "kon niet ..." error is held back.
- They keep their own settings, notifications and feedback, and they appear in the crew list like anyone.

## Onboarding, settings and the changelog

- **The back gesture closes what is on top.** A sheet, the story viewer, a photo lightbox, the profile popup, the
  banner crop and a confirm dialog each take a history entry of their own (`utils/backStack.ts`,
  `hooks/useBackClose.ts`; one shared stack, so one back press closes only the top one). Before, a story opened as the
  first thing in the app had no entry, and back left the app.
- **Put the app on the home screen.** On a phone that has not installed the app, the Hub shows a card "Zet
  Ankerd Con op je beginscherm" and Instellingen has the same one: a one-tap *Installeren* where the browser
  offers it (it is caught at start-up, `utils/install.ts`, because the browser fires the event once), the
  Share-menu steps on iPhone, where it is also the only way to get push messages. "Sluiten" on the Hub card
  hides it for 30 days. Not shown on a desktop, or once the app runs installed.

- The phone number is not asked in onboarding (it is on the profile page). The notification step has the same quick
  choices as Instellingen (Alles, Alleen belangrijk, Alleen betalingen), with Alleen belangrijk chosen to start with; "Sla over voor
  nu" skips only that step. The last button goes to the Agenda.
- **Onboarding** (`pages/onboarding/`) runs on first login: a short greeting from
  the mascot, a feature tour, profile (all optional), notifications (three presets, the separate switches behind
  "Zelf kiezen per melding") and an end that sends you to the Agenda to pick your first event. Admins can preview it.
- **Instellingen** (`pages/SettingsPage.tsx`): notifications, Discord link, theme
  ("Automatisch" follows the phone, or Licht / Donker), accent colour (behind "Wijzigen"),
  greeting, **Aftellen tot op de seconde** (per device, off by default: `store/countdown.store.ts`; `Countdown.tsx` in the stub of the Hub
  card and of the event page counts to midnight of the first day, as events have no start time; the short "over 8 dagen" elsewhere stays), **Databesparing** (per device: `store/dataSaver.store.ts`; the story viewer loads nothing ahead and a video
  only after a tap on "Video afspelen"), a **Discord** row that shows the linked account and, only while the login has another way
  in (`hooks/useLoginProviders.ts`), unlinks it (`unlinkDiscordAccount`: the browser unlinks the identity, which Supabase refuses for the
  last one, then `DELETE /users/me/discord` clears the profile), **Mijn gegevens** (**Mijn gegevens downloaden**: `GET /users/me/export`,
  `services/member_export.py`; **Account laten verwijderen**: not done by the app, `POST /users/me/deletion-request` saves a message under Beheer → Feedback and tells
  every active admin by DM/push, which they cannot switch off; they delete the account in Beheer → Leden), the links (YouTube, Instagram, source code) and QR code to the app, the credits, **Wat is nieuw** (the changelog, under Feedback geven in App; it used to be in the
  account menu, which is now only Mijn profiel, Instellingen, Beheer for admins and Uitloggen) and **Feedback geven**: a sheet where a member
  sends a bug, idea or remark (optionally anonymous, with no name stored) that admins read under
  Beheer → Feedback. Admins can also switch on **Nieuwe feedback** in their notification settings
  (category `feedback_submitted`, in `ADMIN_ONLY_CATEGORIES`): a DM or push per message, anonymous ones
  without a name; only an admin can choose it and a broadcast skips a profile that no longer is one.
  The same group, "Voor beheerders", holds **Nieuwe gebruiker** (category `new_user`, off by default, see
  [Nieuwe gebruiker](#nieuwe-gebruiker-melding-voor-admins) below).
- **Wat is nieuw** (`pages/ChangelogPage.tsx`, opened from Instellingen > App; a release titled with only a version number has its date as the headline): release notes written in the admin
  panel and stored in the database (not `CHANGELOG.md`, which is for developers).

## Admin panel

`pages/admin/`, `backend/app/routers/admin.py` (uploads and the CDN page in `admin_media.py`; announcements, feedback and the changelog in `admin_content.py`), routes under `/admin` and
`/api/admin`. Admin-only, from the account menu.

It is built around the event, because that is what an organiser arrives with. **`/admin` is the menu** (`AdminHomePage`): the
event that is on or comes next with a number per kind of open point (each opens the names), the later events as a row each, the events
that are over while people still have to pay (`unpaidAfter`), and under
"Algemeen" what is not about one event. On a phone there is no other menu: the arrow in the bar goes back. From lg the same list is
the sidebar. The sections and their pages are `ADMIN_SECTIONS` in `pages/admin/constants.ts`; in a section with more pages the title
of the page switches between them (`AdminHead`). How the pages are built: [design-system.md](design-system.md#beheer). A test there fails when an admin page is reachable from nowhere.

**An event** (`/admin/trip/{trip}`, `AdminTripPage`; `?tab=`, `?show=ride`) has five tabs. The name on top switches to another event, also one that is over. Under it, on every tab: how many people go and how many seats there are in all its cars together (`tripCars`: a car counts once for there and back, with the driver's seat, whoever is in it). The tabs are the pages below, given a `trip`:

| Tab | For |
| --- | --- |
| Mensen | "Wie moet nog wat" (the same list as on the event page, `utils/openPoints.ts`), reminding them, who goes and signing them off (`GoingSheet`: like doing it yourself, it asks whether their seat and bed are given up too), and signing others up, for all days or one (`BulkSignUp`) |
| Vervoer | Planning per direction and day: who has no seat yet, the cars, and rows to the map, who leaves later or earlier, all rides and the parking spots |
| Tickets | who has one, see Tickets below |
| Geld | Betalingen of this event |
| Meer | its data and days (`EventEditDrawer`, where it is also deleted), rooms, its activities, open in the app |

**The pages:**

| Page | For |
| --- | --- |
| Leden, Toegang | members and who may log in at all, with the growth chart under the list. A member is deactivated with the switch "Account actief" in the edit sheet (or in bulk through Opties → Selecteren). A profile nobody has logged in to says "Placeholder" (and has a filter), its edit sheet takes a Discord ID (so the first Discord login lands on it), and its row has "Voeg samen met…": a sheet where the admin picks the real member, reads what would move and confirms (`UserMergeSheet`, [security.md](security.md#placeholders-and-merging)) |
| Ritten, Activiteiten | of all events and without one: fix or remove anything, remove single passengers |
| Evenementen, Groepen | trips and their days, series labels, selecting several at once; "Aankomend" / "Geschiedenis" switches the list. The name opens the event in Beheer, the eye in the app |
| Badges | badge images and who has them. Giving one: "Badge geven" on top (pick a member, tick their badges), "Geef deze badge aan" in a badge, or the row "Badges" of a member under Leden (`BadgeToggles.tsx`). Saved at once |
| Tickets | per event (`AdminTicketsPage`, `utils/ticketOverview.ts`; a warning on top when the vote says tickets were bought but people are on no request): the sign-ups split into who is on a ticket payment request and who is not, judged only by the expenses linked to the event whose description looks like tickets (ticked by default, an admin can change the pick on screen; nothing is stored). Names match as people (rename, Discord name, alias). A name on a request that matches no sign-up is listed apart. An admin can mark somebody as having a ticket (bought it themselves) or not by hand (`ticket_marks`, v2.56); that wins over the requests, and "Herstellen" gives the decision back to them. Shows the ticket vote choice per person and holds the vote controls |
| Betalingen | of all events and without one: expenses and shares, including forcing a status. On a scanned receipt an admin searches who had each line, by name or nickname (not once that share is paid or in a settlement). What nobody has chosen on a "Zelf" bill counts as open |
| Aankondigingen, Wat is nieuw | banners and release notes |
| Opslag | every file in the photo bucket, newest first (24 at a time, more as you scroll; videos load their first frame only near the screen), with its uploader (a receipt, under "Bonnen", with its payer; deleting one takes it off the expense); the "Uploaden" button puts an image or video there and gives a link to embed; the viewer's bin deletes a file after a question, whoever uploaded it; "Download … (zip)" saves the current selection (a feature, or one event for story photos) as one zip |
| Inloggen als | act as a member for 30 minutes, except for payments, their name, their login, push and the admin panel; **Logboek** lists who did what as whom ([security.md](security.md#log-in-as)) |
| Tijdreis | set the app's clock to test live or finished trips |
| Feedback | what members sent through Instellingen → Feedback geven, filtered by status (nieuw, gezien, opgelost); anonymous messages show "Anoniem" |
| Schermen | preview the crash, unreachable, forbidden (Discord and Google), 404 and queued-upload screens |
| Onboarding | walk through onboarding without touching a profile. It renders the same `OnboardingFlow` (`pages/onboarding/`) as the real `OnboardingPage`, so it cannot drift; only saving (nothing) and the done button differ |
