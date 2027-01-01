"""
All user-facing message copy for Discord — both bot DMs and webhook embeds.

Edit this file to change what users see. No service logic lives here.
"""

from __future__ import annotations

# ══════════════════════════════════════════════════════════════════════════════
# Bot DMs
# ══════════════════════════════════════════════════════════════════════════════

DM_WELCOME = """\
👋 **Welkom bij Ankerd Con, {name}!**

Je bent toegevoegd aan het platform door een beheerder.

Via de app heb je toegang tot:
• Evenementen bekijken en aanmelden
• Transport en maaltijden plannen
• Je profiel instellen

Open de app om aan de slag te gaan.

Groet,
*De officiële Ankerd Con Bot*
"""

DM_DEACTIVATED = """\
⚠️ **Je Ankerd Con-account is gedeactiveerd.**

Je hebt momenteel geen toegang meer tot het platform. Neem contact op met een van de beheerders voor meer informatie.

Groet,
*De officiële Ankerd Con Bot*
"""

DM_REMOVED = """\
❌ **Je bent verwijderd uit Ankerd Con.**

Je account is verwijderd en je hebt geen toegang meer tot het platform. Neem contact op met een van de beheerders voor meer informatie.

Groet,
*De officiële Ankerd Con Bot*
"""

# ══════════════════════════════════════════════════════════════════════════════
# Per-category DM notifications
# ══════════════════════════════════════════════════════════════════════════════
# Opt-in, per-user — separate from (and additional to) the shared webhook
# channel above, which always posts everything regardless of these.

DM_EVENT_CREATED = "📅 **Nieuw evenement: {event_name}**\n📅 {date}{location_line}\n\nOpen de app voor alle details."
DM_TICKET_SALE_24H = "🎟️ **Kaartverkoop voor {event_name} start over 24 uur!**\n🗓️ {ticket_sale_start}\n\nZet een wekker — populaire tickets gaan snel."
DM_TICKET_SALE_OPEN = "🎟️ **De kaartverkoop voor {event_name} is nu geopend!**\n\nOpen de app voor meer info."
DM_EVENT_REMINDER_7D = "📆 **Over een week is het zover: {event_name}**\n📅 {date}{location_line}"
DM_EVENT_REMINDER_1D = "⏰ **Morgen is het zover: {event_name}**\n📅 {date}{location_line}"
DM_EVENT_REMINDER_DAY_OF = "🎉 **Vandaag is het zover: {event_name}!**{location_line}"
DM_EVENT_MOVED = "📅 **{event_name} is verplaatst naar {date}**\nJe aanmelding, ritten en activiteiten zijn mee verplaatst. Kun je dan niet? Meld je dan af in de app.{link_line}"
DM_EVENT_DAY_ADDED = "📅 **{event_name} heeft er een dag bij: {date}**\nKom je die dag ook? Meld je aan in de app, want dat gaat niet vanzelf.{link_line}"
DM_EVENT_DELETED = "📅 **{event_name} gaat niet door**\nHet staat niet meer in de app en je aanmelding is vervallen."
DM_EVENT_DAY_GONE = "📅 **{event_name} gaat niet door op {date}**\nDie dag staat niet meer in de app en je aanmelding ervoor is vervallen."
DM_RIDE_CREATED = "🚗 **{driver} heeft een nieuwe rit aangemaakt**\n🕐 Vertrek: {departure_time}\n📍 Vanaf: {start_location}\n\nOpen de app om je aan te melden."
DM_RIDE_REMINDER_DRIVER = "🚗 **Je vertrekt om {time} vanaf {start_location}**\n{riders_line}"
DM_RIDE_REMINDER_PASSENGER = "🚗 **{driver} vertrekt om {time} vanaf {start_location}**\nZorg dat je er op tijd bent."
DM_RIDE_CHANGED = "🚗 **De rit van {driver} is aangepast**\n🕐 Vertrek: {departure_time}\n📍 Vanaf: {start_location}"
DM_RIDE_DELETED = "🚗 **De rit van {driver} op {departure_day} gaat niet door**\nJe hebt hiervoor nu geen plek meer. Zoek in de app een andere rit."
DM_RIDE_SEAT_LOST = "🚗 **Je zit niet meer in de rit van {driver} op {departure_day}**\nHeb je nog vervoer nodig? Zoek in de app een andere rit."
DM_RIDE_MOVED = "🚗 **Je rijdt nu mee met {driver}**\nDe rit van {old_driver} op {departure_day} gaat niet door.\n🕐 Vertrek: {departure_time}\n📍 Vanaf: {start_location}"
DM_RIDE_LEFT = "🚗 **{names} {verb} niet meer met je mee op {departure_day}**\nEr is weer plek in je auto."
DM_RIDE_JOINED = "🚗 **{names} {verb} met je mee op {departure_day}**\nDe rit van {old_driver} gaat niet door."
DM_RIDE_LATE = "⏰ **{name} is ongeveer {minutes} minuten later**\nHet gaat om de rit van {driver}, vertrek {departure_time}."
DM_RIDE_COST_ASKED = "💸 **{driver} vraagt € {amount} voor het rijden naar {event}**\n\n{how}"
DM_MEAL_CHANGED = "📌 **{meal_name} is aangepast**\n🕐 {time}{location_line}"
DM_MEAL_DELETED = "📌 **{meal_name} gaat niet door**\nHet stond gepland op {time}."
# What an admin can remind somebody of, in the words of the message (see routers/admin_reminders.py).
OPEN_POINTS = {
    "ticket": "Je hebt nog geen ticket",
    "ride_there": "Je hebt nog geen rit heen",
    "ride_back": "Je hebt nog geen rit terug",
    "room": "Je hebt nog geen kamer",
    "vote": "Je hebt nog geen ticket gekozen in de ticket poll",
    "payment": "Je hebt nog iets te betalen (zie Financiën)",
}
DM_OPEN_POINTS = "👋 **Dit staat voor jou nog open voor {event_name}**\n{points}\n\nRegel het in de app.{link_line}"
DM_MEETING = "📍 **Verzamelen om {time} bij {place}**{purpose_line}\nVan {creator}. Laat in de app weten of je komt."
DM_EXPENSE_CREATED = "💸 **{paid_by} heeft een nieuwe uitgave toegevoegd**\n💰 {amount:.2f} {currency} — {description}\n\nOpen de app om je aandeel te verrekenen."
DM_TEST_NOTIFICATION = "🔔 **Testmelding**\nDit is een proefbericht van Ankerd Con. Zie je dit, dan werken je meldingen."
DM_FEEDBACK_SUBMITTED = "💬 **Nieuwe feedback ({kind}){from_line}**\n{message}\n\nLees en beoordeel hem onder Beheer → Feedback."
DM_DELETION_REQUEST = "🗑️ **{name} wil het account laten verwijderen**\nVerwijder het account en de gegevens onder Beheer → Leden.{link_line}"
DM_NEW_USER = "👋 **{name} heeft voor het eerst ingelogd**\nIs dit iemand van een placeholder? Voeg samen via Beheer → Leden.{link_line}"
DM_TICKET_VOTE_OPENED = "🎟️ **Kies je ticket voor {event_name}**\nStem in de app welk ticket je wilt: {options}."
DM_TICKET_OPTION_CHANGED = "🎟️ **Het ticket dat je koos voor {event_name} is aangepast**\nHet was {was}, het is nu {now}. Je keuze blijft staan. Wil je toch een ander ticket? Kies dan opnieuw in de app.{link_line}"
DM_TICKET_OPTION_GONE = "🎟️ **Het ticket dat je koos voor {event_name} is er niet meer**\nJe koos {was}. Kies een ander ticket in de app.{link_line}"
DM_TICKET_VOTE_BOUGHT = "🎟️ **De tickets voor {event_name} zijn gekocht door {buyer}**\nGekozen: {option}."
DM_MEAL_CREATED = "{emoji} **Nieuwe activiteit: {meal_name}**\n🕐 {time}{location_line}\n\nOpen de app om je aan te melden."

# Settling up — personal DMs to the other member of a settlement (not an
# opt-in category; only the master "DM's toestaan" switch applies).
DM_SETTLEMENT_REQUESTED = "💸 **{creditor} vraagt {amount:.2f} {currency} om jullie uitgaven te verrekenen**\n\nOpen de app om te betalen.{link_line}"
DM_SETTLEMENT_ASKED = "🙋 **{debtor} wil je {amount:.2f} {currency} betalen**\n\nStuur een betaalverzoek (Tikkie of een andere betaallink) vanuit de app.{link_line}"
DM_SETTLEMENT_PAID = "💸 **{debtor} zegt {amount:.2f} {currency} aan je betaald te hebben**\n\nKijk of het binnen is en bevestig het in de app.{link_line}"
DM_SETTLEMENT_CONFIRMED = "✅ **{creditor} heeft je betaling van {amount:.2f} {currency} ontvangen**\nJullie staan weer quitte."
DM_SETTLEMENT_CANCELLED = "↩️ **{name} heeft de afrekening van {amount:.2f} {currency} ingetrokken**\nWat openstond, staat weer open in de app.{link_line}"
DM_SETTLEMENT_UNDONE = "↩️ **{creditor} heeft \"ontvangen\" teruggedraaid voor {amount:.2f} {currency}**\n\nHet staat weer open in de app.{link_line}"
DM_SETTLEMENT_NOT_RECEIVED = "⚠️ **{creditor} heeft je betaling van {amount:.2f} {currency} nog niet ontvangen**\n\nHet bedrag staat weer open in de app.{link_line}"

# Webhook action link labels

LINK_APP_CALENDAR = "📱 Open de app"
