/**
 * The screens `mobile-audit.mjs` visits, on the made-up data of mock mode (src/dev/mock). One entry per
 * screen or state worth looking at: a route, and optionally what to do on it first (open a sheet, a menu).
 *
 *   name      shown in the report and used for the screenshot file
 *   path      what to open (mock mode is added to the address)
 *   role      who is signed in: member (default), admin or viewer
 *   scenario  only in this scenario of the main trip: upcoming, live or past (default: every scenario asked for)
 *   steps     async (page) => {}, run once the screen has loaded; a step that cannot find its button is reported,
 *             it does not stop the run
 */
const click = (matcher) => async (page) => {
  await matcher(page).first().click({ timeout: 3000 });
  await page.waitForTimeout(700);
};
const byLabel = (re) => (page) => page.getByRole("button", { name: re });
const byText = (re) => (page) => page.locator("button, a").filter({ hasText: re });

/** The first row of a list in Beheer, and the first member nobody logged in with yet. */
const adminRow = (page) => page.locator("main ul.card-surface li button");
const tempMember = (page) => adminRow(page).filter({ hasText: "Tijdelijk" });
/** Several steps one after the other: each one is a `click(...)` or any async (page) => {}. */
const then = (...steps) => async (page) => { for (const step of steps) await step(page); };

const TRIP = "/trips/trip-hmia";
const ADMIN_TRIP = "/admin/trip/trip-hmia";

/** With "Aftellen tot op de seconde" on, which is off by default. */
const liveCountdown = async (page) => {
  await page.evaluate(() => localStorage.setItem("ankerd-live-countdown", "on"));
  await page.reload();
  await page.waitForTimeout(1800);
};

/** A photo of a receipt: one grey pixel will do, mock mode makes up what is on it. */
const receiptPhoto = async (page) => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  await page.getByLabel("Foto kiezen").setInputFiles({ name: "bon.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.waitForTimeout(1500);
};

export const screens = [
  // ── The five tabs ──────────────────────────────────────────────────────────
  { name: "hub", path: "/" },
  { name: "hub-countdown", path: "/", steps: liveCountdown },
  { name: "agenda", path: "/calendar" },
  { name: "agenda-link", path: "/calendar", steps: click(byText(/In je telefoonagenda/)) },
  { name: "agenda-recap", path: "/calendar", steps: click(byText(/^Kalender$/)) },
  { name: "agenda-past", path: "/calendar", scenario: "past" },
  { name: "finance", path: "/finance" },
  { name: "crew", path: "/crew" },
  { name: "crew-ping", path: "/crew", scenario: "live", steps: click(byText(/Locatie delen/)) },

  // ── Money ──────────────────────────────────────────────────────────────────
  { name: "finance-ritkosten", path: "/finance", scenario: "live", steps: click(byText(/Jij reed/)) },
  { name: "finance-ritkosten-pay", path: "/finance", scenario: "live", steps: click(byText(/Jij betaalt Sam/)) },
  { name: "finance-settle", path: "/finance?settle=st-1" },
  { name: "finance-settle-lines", path: "/finance", steps: click(byText(/Betaal Sam/)) },
  { name: "finance-expense", path: "/finance?expense=e-1" },
  { name: "finance-expense-edit", path: "/finance?expense=e-1", role: "admin", steps: click(byText(/^Wijzigen$/)) },
  { name: "finance-add-expense-missing", path: "/finance", steps: then(click(byText(/Uitgave toevoegen/)), click(byText(/^Uitgave opslaan$/))) },
  { name: "finance-add-expense", path: "/finance", steps: click(byText(/Uitgave toevoegen/)) },

  { name: "finance-add-expense-receipt", path: "/finance", steps: then(click(byText(/Uitgave toevoegen/)), receiptPhoto) },
  { name: "finance-add-expense-receipt-lines", path: "/finance", steps: then(click(byText(/Uitgave toevoegen/)), receiptPhoto, click(byText(/^Ieder kiest zelf$/))) },
  { name: "finance-add-expense-row", path: "/finance", steps: then(click(byText(/Uitgave toevoegen/)), click(byText(/^Betaallink/))) },

  { name: "finance-add-expense-tickets", path: "/finance", steps: then(click(byText(/Uitgave toevoegen/)), click(byText(/^Verdeling/)), click(byText(/Tickets .* invullen/))) },

  // ── A trip: the page and every sheet that opens over it ───────────────────
  { name: "trip", path: TRIP },
  { name: "trip-day2", path: `${TRIP}?day=d-hmia-2` },
  { name: "trip-transport", path: `${TRIP}?sheet=transport` },
  { name: "trip-food", path: `${TRIP}?sheet=food` },
  { name: "trip-rooms", path: `${TRIP}?sheet=rooms` },
  { name: "trip-cosplay", path: `${TRIP}?sheet=cosplay` },
  { name: "trip-photos", path: `${TRIP}?sheet=photos` },
  { name: "trip-tickets-vote", path: `${TRIP}?openTicket=1` },
  { name: "trip-tickets-closed", path: `${TRIP}?openTicket=1`, role: "admin", steps: then(click(byText(/^Poll beheren/)), click(byText(/^Poll sluiten/))) },
  { name: "trip-tickets-edit", path: `${TRIP}?openTicket=1`, role: "admin", steps: then(click(byText(/^Poll beheren/)), click(byText(/^Tickets en prijzen/))) },
  { name: "trip-tickets-missing", path: `${TRIP}?openTicket=1`, role: "admin", steps: click(byText(/^Nog niet gekozen/)) },
  { name: "trip-tickets-manage", path: `${TRIP}?openTicket=1`, role: "admin", steps: then(click(byText(/^Poll beheren/)), click(byText(/^Tickets zijn gekocht/))) },
  { name: "trip-tickets-other", path: `${TRIP}?openTicket=1`, steps: then(click(byText(/^Nog niet gekozen/)), click(byText(/^Kies voor iemand anders/))) },
  { name: "trip-tickets-bought", path: "/trips/trip-dokomi?openTicket=1" },
  { name: "trip-transport-no-time", path: "/trips/d-gathering?sheet=transport" },
  { name: "trip-transport-question", path: "/trips/d-concert?sheet=transport" },
  { name: "trip-transport-form", path: `${TRIP}?sheet=transport`, steps: click(byText(/Rit aanbieden/)) },
  { name: "trip-transport-ride", path: `${TRIP}?sheet=transport`, steps: click((p) => p.locator("[role=dialog] section .sheet-rows button[aria-expanded]")) },
  { name: "trip-transport-single", path: `${TRIP}?sheet=transport`, steps: then(click(byText(/Rit aanbieden/)), click(byText(/^Terug$/)), click(byText(/^Wie rijdt/))) },
  { name: "trip-admin", path: TRIP, role: "admin" },
  { name: "trip-rooms-admin", path: `${TRIP}?sheet=rooms`, role: "admin" },
  { name: "trip-rooms-room", path: `${TRIP}?sheet=rooms`, steps: click((p) => p.locator("[role=dialog] section[aria-label=Kamers] button[aria-expanded]")) },
  { name: "trip-rooms-open", path: `${TRIP}?sheet=rooms`, steps: then(click(byText(/^Goed om te weten/)), click(byText(/^Nog geen kamer/))) },
  { name: "trip-rooms-add", path: `${TRIP}?sheet=rooms`, steps: click(byText(/Nieuwe kamer/)) },
  { name: "trip-rooms-edit", path: `${TRIP}?sheet=rooms`, steps: then(click((p) => p.locator("[role=dialog] section[aria-label=Kamers] button[aria-expanded]")), click(byText(/^Kamer wijzigen$/))) },
  { name: "trip-rooms-bulk", path: `${TRIP}?sheet=rooms`, steps: then(click(byText(/Nieuwe kamer/)), click(byText(/^Meerdere kamers tegelijk/))), role: "admin" },
  { name: "trip-cosplay-form", path: `${TRIP}?sheet=cosplay`, steps: click(byText(/^Cosplay toevoegen$/)) },
  { name: "trip-cosplay-detail", path: `${TRIP}?sheet=cosplay`, steps: click(byText(/Zenitsu/)) },
  { name: "trip-cosplay-edit", path: `${TRIP}?sheet=cosplay`, role: "admin", steps: then(click((p) => p.locator("[role=dialog] button.card-surface-hover")), click(byText(/^Wijzigen$/))) },
  { name: "trip-meal-form", path: TRIP, steps: click(byLabel(/Activiteit toevoegen/)) },
  { name: "trip-meal-form-empty", path: TRIP, steps: then(click(byLabel(/Activiteit toevoegen/)), click(byText(/^Activiteit opslaan$/))) },
  { name: "trip-open-points", path: TRIP, role: "admin", steps: click(byText(/^Wie moet nog wat$/)) },
  { name: "trip-practical", path: TRIP, steps: click(byText(/^Info$/)) },
  // Signed up, so the card starts folded: what is inside it needs the arrow first.
  { name: "trip-card-open", path: TRIP, steps: click((p) => p.locator("button[aria-expanded=false]").filter({ has: p.locator("h1") })) },
  { name: "trip-participants", path: TRIP, steps: async (page) => { await click((p) => p.locator("button[aria-expanded=false]").filter({ has: p.locator("h1") }))(page); await click((p) => p.locator("article button[aria-haspopup=dialog]"))(page); } },
  { name: "trip-today", path: TRIP, scenario: "live" },
  { name: "trip-countdown", path: "/trips/trip-dokomi", steps: liveCountdown },
  { name: "trip-single-day", path: "/trips/d-gathering" },
  { name: "trip-past", path: "/trips/trip-hdcc25" },
  { name: "trip-travel-day", path: "/trips/trip-dokomi" },

  { name: "trip-switcher", path: TRIP, steps: click(byText(/^Andere evenementen/)) },
  // Signing off with a seat, a dinner and a bed still yours: the question with three answers.
  { name: "trip-sign-off", path: TRIP, scenario: "upcoming", steps: then(click((p) => p.locator("button[aria-expanded=false]").filter({ hasText: /HMIA/ })), click((p) => p.locator("article").filter({ hasText: /HMIA/ }).getByRole("button", { name: /^Afmelden$/ }))) },

  // ── Detail pages ───────────────────────────────────────────────────────────
  { name: "meal", path: "/meals/m-dinner" },
  { name: "meal-long-title", path: "/meals/m-escape" },
  { name: "meal-viewer", path: "/meals/m-escape", role: "viewer" },
  // m-game: you are not on the list, so the button is "Aanmelden". m-dinner: you are, so it is "Iemand aanmelden".
  { name: "meal-edit", path: "/meals/m-dinner", role: "admin", steps: click(byLabel(/^Activiteit bewerken$/)) },
  { name: "meal-rsvp-sheet", path: "/meals/m-game", steps: click(byText(/iemand anders/)) },
  { name: "meal-rsvp-other-sheet", path: "/meals/m-dinner", steps: click(byText(/iemand anders/)) },
  { name: "meal-undo-toast", path: "/meals/m-dinner", steps: click(byText(/^\s*Afmelden$/)) },
  { name: "meal-assign-sheet", path: "/meals/m-dinner", steps: click(byText(/Iemand indelen/)) },
  { name: "ride", path: "/rides/r-1" },
  { name: "ride-edit", path: "/rides/r-4", steps: click(byLabel(/^Rit wijzigen$/)) },
  { name: "ride-remove-sheet", path: "/rides/r-1", role: "admin", steps: click(byLabel(/^Rit verwijderen$/)) },
  { name: "ride-restaurant", path: "/rides/r-7" },
  { name: "ride-viewer", path: "/rides/r-1", role: "viewer" },
  { name: "ride-admin", path: "/rides/r-1", role: "admin" },
  { name: "ride-claim-sheet", path: "/rides/r-1", steps: click(byText(/Iemand anders/)) },
  { name: "profile-me", path: "/profile/u-gavin" },
  { name: "profile-me-dress-up", path: "/profile/u-gavin", steps: click(byText(/^Aanpassen$/)) },
  { name: "profile-other", path: "/profile/u-sam" },
  { name: "profile-long-name", path: "/profile/u-long" },
  { name: "profile-not-found", path: "/profile/niemand-bekend" },
  { name: "not-found", path: "/dit-bestaat-niet" },

  // ── Settings ───────────────────────────────────────────────────────────────
  { name: "settings", path: "/settings" },
  { name: "settings-feedback", path: "/settings", steps: click(byText(/Feedback geven/)) },
  { name: "notifications", path: "/settings/notifications" },
  { name: "changelog", path: "/settings/changelog" },

  // ── Overlays on the hub ────────────────────────────────────────────────────
  { name: "hub-quick-offer", path: "/", steps: click(byText(/Rit aanbieden/)) },
  { name: "hub-ticket", path: "/", steps: click(byText(/ticket opgeslagen/i)) },
  { name: "hub-meeting-form", path: "/", scenario: "live", steps: click(byText(/verzamelpunt/i)) },
  { name: "hub-announcements", path: "/", steps: click(byText(/\+1/)) },
  { name: "hub-account-menu", path: "/", steps: click(byLabel(/account|menu|profiel/i)) },
  { name: "hub-search", path: "/", steps: click(byLabel(/zoeken/i)) },
  { name: "hub-story-viewer", path: "/", scenario: "live", steps: click(byText(/^(ma|di|wo|do|vr|za|zo) \d+$/)) },

  // ── What a read-only member and an admin see ──────────────────────────────
  { name: "hub-viewer", path: "/", role: "viewer" },
  { name: "trip-viewer", path: TRIP, role: "viewer" },
  { name: "hub-admin", path: "/", role: "admin" },

  // ── The admin panel ────────────────────────────────────────────────────────
  { name: "finance-receipt", path: "/finance", role: "member", steps: click(byText(/Eten op de bon/)) },
  { name: "admin-dashboard", path: "/admin", role: "admin" },
  { name: "admin-users", path: "/admin/users", role: "admin" },
  { name: "admin-users-switch", path: "/admin/users", role: "admin", steps: click((p) => p.locator("h1 button")) },
  { name: "admin-users-options", path: "/admin/users", role: "admin", steps: click(byLabel(/^Opties$/)) },
  { name: "admin-users-empty", path: "/admin/users", role: "admin", steps: async (page) => { await page.getByPlaceholder(/Zoek/).first().fill("zzzz"); await page.waitForTimeout(600); } },
  { name: "admin-users-add", path: "/admin/users", role: "admin", steps: click(byLabel(/^Nieuw lid$/)) },
  { name: "admin-users-selected", path: "/admin/users", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Meerdere selecteren$/)), click(byText(/^Alles$/))) },
  { name: "admin-users-bulk-delete", path: "/admin/users", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Meerdere selecteren$/)), click(byText(/^Alles$/)), click(byText(/^Verwijderen$/))) },
  { name: "admin-users-edit", path: "/admin/users", role: "admin", steps: click(adminRow) },
  { name: "admin-users-badges", path: "/admin/users", role: "admin", steps: then(click(adminRow), click((p) => p.locator("[role=dialog] button").filter({ hasText: /^Badges/ }))) },
  { name: "admin-users-delete", path: "/admin/users", role: "admin", steps: then(click(adminRow), click(byText(/^Lid verwijderen$/))) },
  { name: "admin-users-growth", path: "/admin/users", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Groei per maand/))) },
  { name: "admin-users-log", path: "/admin/users", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Logboek/))) },
  { name: "admin-users-placeholders", path: "/admin/users", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Tijdelijke leden/))) },
  { name: "admin-users-merge", path: "/admin/users", role: "admin", steps: then(click(tempMember), click(byText(/^Samenvoegen met een lid/))) },
  {
    name: "admin-users-merge-preview", path: "/admin/users", role: "admin",
    steps: then(
      then(click(tempMember), click(byText(/^Samenvoegen met een lid/))),
      async (page) => { await page.getByPlaceholder(/Zoek een lid/).fill("Sam"); await page.waitForTimeout(300); },
      click((p) => p.getByRole("button", { name: /Sam$/ })),
    ),
  },
  { name: "admin-whitelist", path: "/admin/whitelist", role: "admin" },
  { name: "admin-whitelist-add", path: "/admin/whitelist", role: "admin", steps: click(byLabel(/^Toegang geven$/)) },
  { name: "admin-rides", path: "/admin/rides", role: "admin" },
  { name: "admin-rides-options", path: "/admin/rides", role: "admin", steps: click(byLabel(/^Opties$/)) },
  { name: "admin-rides-edit", path: "/admin/rides", role: "admin", steps: click(adminRow) },
  { name: "admin-rides-activity", path: "/admin/rides", role: "admin", steps: click((p) => adminRow(p).filter({ hasText: /rijden|geen auto/ })) },
  { name: "admin-trip", path: ADMIN_TRIP, role: "admin" },
  { name: "admin-trip-rides-open", path: `${ADMIN_TRIP}?show=ride`, role: "admin" },
  { name: "admin-trip-remind", path: ADMIN_TRIP, role: "admin", steps: click(byText(/^Herinneren$/)) },
  { name: "admin-trip-remind-one", path: ADMIN_TRIP, role: "admin", steps: click((p) => p.locator("main .sheet-rows button")) },
  { name: "admin-trip-signup", path: ADMIN_TRIP, role: "admin", steps: click(byText(/^Anderen aanmelden/)) },
  { name: "admin-trip-going", path: ADMIN_TRIP, role: "admin", steps: click(byText(/^Wie gaat er mee/)) },
  { name: "admin-planning", path: "/admin/planning", role: "admin" },
  { name: "admin-planning-seat", path: `${ADMIN_TRIP}?tab=transport`, role: "admin", steps: click(byText(/Kies auto$/)) },
  { name: "admin-planning-car", path: `${ADMIN_TRIP}?tab=transport`, role: "admin", steps: click((p) => p.locator("section", { hasText: "Auto's heen" }).locator("button")) },
  { name: "admin-planning-for", path: `${ADMIN_TRIP}?tab=transport`, role: "admin", steps: click(byText(/^Auto voor een ander$/)) },
  { name: "admin-planning-discord", path: `${ADMIN_TRIP}?tab=transport`, role: "admin", steps: click(byText(/^Vraag in Discord$/)) },
  { name: "admin-planning-map", path: `${ADMIN_TRIP}?tab=transport&view=map`, role: "admin" },
  { name: "admin-planning-visitors", path: `${ADMIN_TRIP}?tab=transport&view=visitors`, role: "admin" },
  { name: "admin-trip-rides", path: `${ADMIN_TRIP}?tab=transport&view=rides`, role: "admin" },
  { name: "admin-trip-parking", path: `${ADMIN_TRIP}?tab=transport&view=parking`, role: "admin" },
  { name: "admin-tickets", path: "/admin/tickets", role: "admin" },
  { name: "admin-tickets-person", path: `${ADMIN_TRIP}?tab=tickets`, role: "admin", steps: click((p) => p.locator("main .sheet-rows button").nth(1)) },
  { name: "admin-tickets-has", path: `${ADMIN_TRIP}?tab=tickets`, role: "admin", steps: click(byText(/^Heeft een ticket/)) },
  { name: "admin-tickets-requests", path: `${ADMIN_TRIP}?tab=tickets`, role: "admin", steps: click(byText(/^Betaalverzoeken/)) },
  { name: "admin-tickets-poll", path: `${ADMIN_TRIP}?tab=tickets`, role: "admin", steps: click(byText(/^Ticket poll/)) },
  { name: "admin-trip-money", path: `${ADMIN_TRIP}?tab=money`, role: "admin" },
  { name: "admin-trip-more", path: `${ADMIN_TRIP}?tab=more`, role: "admin" },
  { name: "admin-trip-activities", path: `${ADMIN_TRIP}?tab=more&view=activities`, role: "admin" },
  { name: "admin-trip-edit", path: `${ADMIN_TRIP}?tab=more`, role: "admin", steps: click(byText(/^Gegevens en dagen/)) },
  { name: "admin-trip-edit-days", path: `${ADMIN_TRIP}?tab=more`, role: "admin", steps: then(click(byText(/^Gegevens en dagen/)), click(byText(/^Dagen/))) },
  { name: "admin-trip-edit-tickets", path: `${ADMIN_TRIP}?tab=more`, role: "admin", steps: then(click(byText(/^Gegevens en dagen/)), click(byText(/^Tickets en links/))) },
  { name: "admin-trip-edit-move", path: `${ADMIN_TRIP}?tab=more`, role: "admin", steps: then(click(byText(/^Gegevens en dagen/)), click(byText(/^Dagen/)), click(byText(/Hele evenement verplaatsen/))) },
  { name: "admin-trip-gone", path: "/admin/trip/weg", role: "admin" },
  { name: "admin-parking", path: "/admin/parking", role: "admin" },
  { name: "admin-parking-open", path: "/admin/parking", role: "admin", steps: click((p) => p.locator("main .sheet-rows button")) },
  { name: "admin-meals", path: "/admin/meals", role: "admin" },
  { name: "admin-meals-edit", path: "/admin/meals", role: "admin", steps: click(adminRow) },
  { name: "admin-meal-categories", path: "/admin/meal-categories", role: "admin" },
  { name: "admin-meal-categories-edit", path: "/admin/meal-categories", role: "admin", steps: click(adminRow) },
  { name: "admin-meal-categories-order", path: "/admin/meal-categories", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Volgorde wijzigen$/))) },
  { name: "admin-events", path: "/admin/events", role: "admin" },
  { name: "admin-events-new", path: "/admin/events", role: "admin", steps: click(byLabel(/^Nieuw evenement$/)) },
  { name: "admin-events-history", path: "/admin/events", role: "admin", steps: then(click(byLabel(/^Opties$/)), click(byText(/^Geweest$/))) },
  { name: "admin-event-groups", path: "/admin/event-groups", role: "admin" },
  { name: "admin-event-groups-edit", path: "/admin/event-groups", role: "admin", steps: click(adminRow) },
  { name: "admin-badges", path: "/admin/badges", role: "admin" },
  { name: "admin-badges-edit", path: "/admin/badges", role: "admin", steps: click(adminRow) },
  { name: "admin-badges-assign", path: "/admin/badges", role: "admin", steps: then(click(byText(/^Badge geven$/)), click((p) => p.locator("[role=dialog] .sheet-rows button"))) },
  { name: "admin-betalingen", path: "/admin/betalingen", role: "admin" },
  { name: "admin-betalingen-person", path: "/admin/betalingen", role: "admin", steps: click(adminRow) },
  { name: "admin-betalingen-expenses", path: "/admin/betalingen", role: "admin", steps: click(byText(/^Per uitgave$/)) },
  { name: "admin-betalingen-open", path: "/admin/betalingen", role: "admin", steps: then(click(byText(/^Per uitgave$/)), click(byText(/^Hotel, 2 nachten/))) },
  { name: "admin-betalingen-receipt", path: "/admin/betalingen", role: "admin", steps: then(click(byText(/^Per uitgave$/)), click(byText(/^Eten op de bon/))) },
  { name: "admin-announcements", path: "/admin/announcements", role: "admin" },
  { name: "admin-announcements-edit", path: "/admin/announcements", role: "admin", steps: click(adminRow) },
  { name: "admin-changelog", path: "/admin/changelog", role: "admin" },
  { name: "admin-changelog-edit", path: "/admin/changelog", role: "admin", steps: click(adminRow) },
  { name: "admin-time-travel", path: "/admin/time-travel", role: "admin" },
  { name: "admin-screens", path: "/admin/screens", role: "admin" },
  { name: "status-crash", path: "/admin/screens", role: "admin", steps: click(byText(/^Er ging iets mis/)) },
  { name: "status-unreachable", path: "/admin/screens", role: "admin", steps: click(byText(/^Kan de server niet bereiken/)) },
  { name: "status-forbidden", path: "/admin/screens", role: "admin", steps: click(byText(/^Geen toegang(?! ?\()/)) },
  { name: "admin-cdn", path: "/admin/cdn", role: "admin" },
  { name: "admin-cdn-options", path: "/admin/cdn", role: "admin", steps: click(byLabel(/^Opties$/)) },
  { name: "admin-cdn-upload", path: "/admin/cdn", role: "admin", steps: click(byText(/^Uploaden$/)) },
  { name: "admin-feedback", path: "/admin/feedback", role: "admin" },
  { name: "admin-feedback-open", path: "/admin/feedback", role: "admin", steps: click(adminRow) },
  { name: "admin-preview-onboarding", path: "/admin/preview/onboarding", role: "admin" },
];
