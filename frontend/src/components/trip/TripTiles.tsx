import { photoDays } from "../../utils/tripPhotos";
import { useTransportAnswers } from "../../hooks/useRides";
import { useEffect, useRef, useState } from "react";
import { BedDouble, Camera, Car, CloudSun, FileText, Image as ImageIcon, Info, Lock, Sparkles, Ticket as TicketIcon, Trash2, Wallet } from "lucide-react";
import { Segmented } from "../common/Segmented";
import { StartTicketVote, TicketBars, TicketBoughtView, TicketPollManage, TicketVoteView, choiceLabel } from "./TicketVote";
import { OutlierList } from "./Outliers";
import { TicketViewer } from "./TicketViewer";
import { askConfirm } from "../../store/confirm.store";
import { SheetRows } from "./SheetRow";
import { StoryUploadButton } from "../story/StoryUploadButton";
import { DayChips } from "./DayChips";
import { TripSheet } from "./TripSheet";
import { WeatherCard, ClimateAverageCard, WeatherSkeleton } from "../event/WeatherCard";
import { EventPractical } from "../event/EventPractical";
import { EventLinks } from "../event/EventLinks";
import { TilePill, TripTile } from "./TripTile";
import { MissingPeopleSheet } from "./MissingPeopleSheet";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useMyNames } from "../../hooks/useUsers";
import { useEventWeather } from "../../hooks/useEventWeather";
import { useUsers } from "../../hooks/useUsers";
import { myTicketChoice, tallyTicketPoll } from "../../utils/ticketPoll";
import { routes } from "../../config/routes";
import { toDateKey, todayKey } from "../../utils/date";
import { dayShort } from "../../utils/multiDay";
import { roomPhrase } from "../../utils/rooms";
import { practicalTopics } from "../../utils/practicalInfo";
import { countOf, formatAmount, formatBytes, ticketSaleLine } from "../../utils/format";
import { defaultTripDayId, tripGaps, tripInfo, tripRides, tripOutliers, tripPhase, tripRoomGaps, type Trip, type TripPhase } from "../../utils/trips";
import { groupPeople } from "../../utils/people";
import { useLocalTicketsStore } from "../../store/localTickets.store";
import { makeTicketThumbnail, type LocalTicket } from "../../utils/localTickets";
import type { CalendarEvent, Cosplay, Expense, HotelRoom, Meal, Ride, StoryDaySummary, TicketPoll, User } from "../../types";

/** The small "add" button in the corner of a tile: the standard blue, as a 36 px square like every icon button. */
const ADD_BUTTON_CLASS = "icon-btn bg-brand text-brand-on hover:bg-brand hover:text-brand-on hover:opacity-90";

const sameName = (names: string[]) => (n: string) => names.some((m) => m.toLowerCase() === n.toLowerCase());
/** ["Gavin", "Sanne", "Luuk"] → "Gavin, Sanne en Luuk". */
const joinNames = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} en ${names[names.length - 1]}`);

/* ── Vervoer ─────────────────────────────────────────────────────────────── */

export function TransportTile({ trip, phase, rides, meals }: { trip: Trip; phase: TripPhase; rides: Ride[]; meals: Meal[] }) {
  const { data: users = [] } = useUsers();
  const tripRideList = tripRides(rides, meals, trip).filter((r) => r.direction !== "Restaurant");
  const { data: answers = [] } = useTransportAnswers(trip.id);
  const gaps = tripGaps(trip, rides, meals, users, answers).transport;
  const cars = groupPeople(tripRideList.filter((r) => !r.is_public_transport).map((r) => r.driver), users).length;
  const missingBack = gaps.filter((g) => g.items.includes("Terug")).length;
  const missing = phase === "live" ? missingBack : gaps.length;
  // Who the pill counts: once the trip is on, only the ones still without a ride back.
  const missingPeople = (phase === "live" ? gaps.filter((g) => g.items.includes("Terug")) : gaps).map((g) => ({
    name: g.name,
    detail: phase === "live" ? "Terug" : g.items.join(" & "),
  }));
  const [missingOpen, setMissingOpen] = useState(false);

  return (
    <>
    <TripTile
      icon={Car}
      label="Vervoer"
      summary={
        tripRideList.length === 0
          ? phase === "past" ? "Geen ritten" : "Nog geen ritten"
          : cars === 0 ? countOf(tripRideList.length, "rit", "ritten") : countOf(cars, "auto", "auto's")
      }
      to={routes.trip.view(trip.id, "transport")}
      pill={
        phase !== "past" &&
        missing > 0 && (
          // The row itself links to the transport sheet; the pill opens the names instead.
          <button
            type="button"
            aria-label={`Bekijk wie nog geen rit heeft (${missing})`}
            onClick={() => setMissingOpen(true)}
            className="hit-area shrink-0 cursor-pointer rounded-full transition-opacity hover:opacity-80"
          >
            <TilePill>{missing} zonder rit</TilePill>
          </button>
        )
      }
    />
    {/* Outside the tile: it is a link, and a click inside a portalled sheet still bubbles up to it. */}
    <MissingPeopleSheet
      open={missingOpen}
      onClose={() => setMissingOpen(false)}
      trip={trip}
      title="Zonder rit"
      intro={phase === "live" ? "Deze mensen hebben nog geen rit terug." : "Deze mensen gaan mee, maar hebben nog geen rit heen en/of terug."}
      people={missingPeople}
    />
    </>
  );
}

/* ── Hotel ──────────────────────────────────────────────────────────────── */

export function RoomsTile({ trip, phase, rooms, users, myNames }: { trip: Trip; phase: TripPhase; rooms: HotelRoom[]; users: User[]; myNames: string[] }) {
  const isMine = sameName(myNames);
  const myRoom = rooms.find((r) => r.occupants.some(isMine));
  const roommates = myRoom?.occupants.filter((o) => !isMine(o)) ?? [];
  const missing = phase === "upcoming" ? tripRoomGaps(trip, rooms, users).length : 0;
  const summary = myRoom
    ? `Jij slaapt in ${roomPhrase(myRoom)}${roommates.length ? ` met ${joinNames(roommates)}` : ""}`
    : rooms.length > 0 ? countOf(rooms.length, "kamer", "kamers") : "Nog geen kamers";
  return (
    <TripTile
      icon={BedDouble}
      label="Hotel"
      summary={summary}
      to={routes.trip.view(trip.id, "rooms")}
      pill={missing > 0 && rooms.length > 0 && <TilePill>{missing} zonder kamer</TilePill>}
    />
  );
}

/* ── Cosplay ─────────────────────────────────────────────────────────────── */

export function CosplayTile({ trip, cosplays, myNames }: { trip: Trip; cosplays: Cosplay[]; myNames: string[] }) {
  const ids = new Set(trip.eventIds);
  const list = cosplays.filter((c) => c.linked_event_ids.some((id) => ids.has(id)));
  const mine = list.find((c) => sameName(myNames)(c.user_name));
  return (
    <TripTile
      icon={Sparkles}
      label="Cosplay"
      summary={list.length === 0 ? "Nog geen cosplays" : `${countOf(list.length, "cosplay", "cosplays")}${mine ? `, jij als ${mine.character_name}` : ""}`}
      to={routes.trip.view(trip.id, "cosplay")}
    />
  );
}

/* ── Foto's ──────────────────────────────────────────────────────────────── */

// The upload button wears the same blue `icon-btn` as the "+" on the Activiteiten tile (ADD_BUTTON_CLASS).
const UPLOAD_BUTTON_CLASS = ADD_BUTTON_CLASS;

/**
 * Opens the story viewer directly on the most relevant day instead of
 * linking to a separate Foto's page — there's little here that the tile
 * doesn't already show. Also carries its own upload button (same one as the
 * trip ticket's camera icon) so adding a photo doesn't require hunting for
 * it elsewhere.
 */
export function PhotosTile({ trip, phase, summary, onOpenDay, uploadDayId }: { trip: Trip; phase: TripPhase; summary?: Record<string, StoryDaySummary>; onOpenDay: (dayId: string, takenOn?: string | null) => void; uploadDayId?: string }) {
  const viewer = useIsViewer();
  const entries = photoDays(trip, summary);
  const total = entries.reduce((sum, x) => sum + x.count, 0);
  const today = todayKey();
  const todayEntry = entries.find((x) => toDateKey(x.date) === today);
  const todayCount = todayEntry?.count ?? 0;
  const previews = entries.filter((x) => x.preview);

  return (
    <TripTile
      icon={Camera}
      label="Foto's"
      summary={total === 0
        ? phase === "past" ? "Er zijn geen foto's toegevoegd" : "Voeg de eerste foto toe"
        : phase === "live" && todayCount > 0 ? `${countOf(total, "foto", "foto's")}, ${todayCount} van vandaag` : countOf(total, "foto", "foto's")}
      to={total > 0 ? routes.trip.view(trip.id, "photos") : undefined}
      action={uploadDayId && !viewer && <StoryUploadButton eventDayId={uploadDayId} className={UPLOAD_BUTTON_CLASS} />}
    >
      {previews.length > 0 && (
        <span className="flex items-center gap-1.5">
          {previews.map((x) => (
            <button
              key={x.key}
              type="button"
              onClick={() => onOpenDay(x.dayId, x.takenOn)}
              aria-label={`Foto's van ${dayShort(x.date)}`}
              className="relative rounded-md"
            >
              <img loading="lazy" decoding="async" src={x.preview} alt="" className="h-16 w-12 rounded-md object-cover" />
            </button>
          ))}
        </span>
      )}
    </TripTile>
  );
}

/* ── Uitgaven ────────────────────────────────────────────────────────────── */

/** The trip's shared costs, your share of them and how much of that you still have to pay. */
export function tripCosts(trip: Trip, expenses: Expense[], myNames: string[]) {
  const isMine = sameName(myNames);
  const ids = new Set(trip.eventIds);
  const list = expenses.filter((e) => e.linked_event_id && ids.has(e.linked_event_id));
  // Only euros add up; an expense in yen is in the list and on Financiën.
  const euros = list.filter((e) => (e.currency || "EUR") === "EUR");
  const total = euros.reduce((s, e) => s + e.amount, 0);
  const myShares = euros.flatMap((e) => e.shares.filter((s) => isMine(s.participant)).map((s) => ({ s, e })));
  const myTotal = myShares.reduce((sum, x) => sum + x.s.amount, 0);
  const open = myShares.filter((x) => x.s.status === "pending" && !isMine(x.e.paid_by)).reduce((sum, x) => sum + x.s.amount, 0);
  return { list, total, myTotal, open };
}

export function ExpensesTile({ trip, phase, expenses, myNames }: { trip: Trip; phase: TripPhase; expenses: Expense[]; myNames: string[] }) {
  const { list, myTotal, open } = tripCosts(trip, expenses, myNames);
  // Your share that is not paid yet. Not "te betalen": what they owe you comes off it, and Financiën works that out.
  const summary = list.length === 0
    ? phase === "past" ? "Geen kosten" : "Nog geen kosten"
    : open > 0 ? `${formatAmount(open)} van jouw deel staat nog open`
    : myTotal > 0 ? `Jouw deel is ${formatAmount(myTotal)}` : countOf(list.length, "uitgave", "uitgaven");
  return <TripTile icon={Wallet} label="Kosten" summary={summary} to={routes.tripExpenses.view(trip.id)} />;
}

/* ── Weer ────────────────────────────────────────────────────────────────── */

export function WeatherTile({ trip, onOpen }: { trip: Trip; onOpen: () => void }) {
  const first = trip.days.find((d) => toDateKey(d.date) >= todayKey()) ?? trip.days[0];
  const { data } = useEventWeather(trip.location, toDateKey(first.date), trip.locationCoords);
  const max = data && Math.round(data.kind === "forecast" ? data.data.temp_max : data.data.temp_max_avg);
  return (
    <TripTile
      icon={CloudSun}
      label="Weer"
      summary={data ? `${data.kind === "climate" ? "Gemiddeld " : ""}${max}°, ${data.data.description.toLowerCase()}` : "Nog geen weer"}
      onOpen={onOpen}
    />
  );
}

/** Opened from the Weer tile — a day picker (multi-day trips) plus that day's forecast. */
export function WeatherSheet({ open, onClose, trip }: { open: boolean; onClose: () => void; trip: Trip }) {
  const [dayId, setDayId] = useState(() => defaultTripDayId(trip));
  const day = trip.days.find((d) => d.ev.id === dayId) ?? trip.days[0];
  const { data: weather, isLoading } = useEventWeather(trip.location, toDateKey(day.date), trip.locationCoords);

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      title="Weer"
      subtitle={trip.title}
      headerExtra={trip.days.length > 1 ? <DayChips days={trip.days} value={day.ev.id} onChange={(id) => id && setDayId(id)} /> : undefined}
    >
      <div className="space-y-3">
        {isLoading ? (
          <WeatherSkeleton />
        ) : weather?.kind === "forecast" ? (
          <WeatherCard weather={weather.data} />
        ) : weather?.kind === "climate" ? (
          <ClimateAverageCard climate={weather.data} />
        ) : (
          <div className="card-surface px-5 py-4 text-sm text-ink-3">Geen weersdata beschikbaar voor deze locatie.</div>
        )}
      </div>
    </TripSheet>
  );
}

/* ── Info ───────────────────────────────────────────────────────────── */

export function hasPracticalInfo(info: CalendarEvent): boolean {
  return !!(
    info.special_instructions || info.parking_info || info.what_to_bring || info.locker_info ||
    info.website || info.ticket_url || info.ticket_sale_start || (info.ticket_types?.length ?? 0) > 0
  );
}

export function PracticalTile({ info, trip, onOpen }: { info: CalendarEvent; trip: Trip; onOpen: () => void }) {
  const { data: users = [] } = useUsers();
  // Without a "Let op" the row says what is inside.
  const topics = practicalTopics(info, tripOutliers(trip, users).length > 0).join(", ").replace(/^./, (c) => c.toUpperCase());
  return <TripTile icon={Info} label="Info" summary={info.special_instructions ? `Let op: ${info.special_instructions}` : topics} onOpen={onOpen} />;
}

/** Opened from the Info tile — who's missing which days, plus parking, tickets and the rest. */
export function PracticalSheet({ open, onClose, info, trip }: { open: boolean; onClose: () => void; info: CalendarEvent; trip: Trip }) {
  const { data: users = [] } = useUsers();
  const outliers = tripOutliers(trip, users);
  const hasRows = !!(info.special_instructions || info.parking_info || info.what_to_bring || info.locker_info);
  const hasLinks = !!(info.website || info.ticket_url || info.ticket_sale_start || (info.ticket_types?.length ?? 0) > 0);
  return (
    <TripSheet open={open} onClose={onClose} title="Info" subtitle={trip.title}>
      <div className="space-y-8">
        {hasRows && <EventPractical event={info} />}
        {outliers.length > 0 && (
          <div>
            <p className="section-label">Niet alle dagen erbij</p>
            <OutlierList outliers={outliers} />
          </div>
        )}
        {hasLinks && <EventLinks event={info} />}
      </div>
    </TripSheet>
  );
}

/* ── Mijn ticket (this device only) ─────────────────────────────────────── */

const TICKET_MAX_BYTES = 15 * 1024 * 1024; // 15 MB — generous for a screenshot or a vendor PDF
const TICKET_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf";

/** Answers "have I saved my ticket for this trip" — nothing here ever leaves the device. */
export function TicketTile({ trip, poll, onOpen }: { trip: Trip; poll?: TicketPoll | null; onOpen: () => void }) {
  const items = useLocalTicketsStore((s) => s.items);
  const hydrate = useLocalTicketsStore((s) => s.hydrate);
  const { data: users = [] } = useUsers();
  const { myNames } = useMyNames();
  useEffect(() => {
    hydrate();
  }, [hydrate]);
  const count = items.filter((t) => t.eventId === trip.id).length;

  // A vote that is open takes the whole row; once the tickets are bought it is a small line again. Once the trip is
  // under way the choice is over in practice, and the row would only push Vervoer and Hotel down.
  if (poll?.status === "open" && tripPhase(trip) !== "live") {
    const tally = tallyTicketPoll(poll, users);
    const myChoice = myTicketChoice(poll, myNames);
    const sale = tripInfo(trip).ticket_sale_start;
    return (
      // "Ticketkeuze": which ticket everyone wants, before somebody buys them. "Mijn ticket" is your own file.
      <TripTile
        icon={TicketIcon}
        label="Ticketkeuze"
        summary={`${tally.voters.length === 0 ? "Nog niemand heeft gekozen" : `${tally.voters.length} ${tally.voters.length === 1 ? "heeft" : "hebben"} gekozen`}${sale ? ` · ${ticketSaleLine(sale)}` : ""}`}
        onOpen={onOpen}
      >
        <TicketBars tally={tally} myChoice={myChoice} />
      </TripTile>
    );
  }

  const saved = count > 0 ? "Bewaard op dit toestel" : "Bewaar hier een foto of pdf van je ticket";
  if (poll?.status === "bought") {
    const mine = choiceLabel(poll, myTicketChoice(poll, myNames));
    return <TripTile icon={TicketIcon} label="Mijn ticket" summary={`Gekocht door ${poll.buyer}${mine ? ` · jij: ${mine}` : ""} · ${count > 0 ? "bewaard op dit toestel" : "bewaar het hier"}`} onOpen={onOpen} />;
  }
  if (poll?.status === "closed") {
    const mine = choiceLabel(poll, myTicketChoice(poll, myNames));
    return <TripTile icon={TicketIcon} label="Mijn ticket" summary={`Ticketkeuze gesloten${mine ? ` · jij: ${mine}` : ""} · ${count > 0 ? "bewaard op dit toestel" : "bewaar je ticket hier"}`} onOpen={onOpen} />;
  }
  return <TripTile icon={TicketIcon} label="Mijn ticket" summary={saved} onOpen={onOpen} />;
}

/** One saved ticket: a thumbnail for an image, an icon for a PDF, tap to open full-screen. */
function TicketRow({ ticket, onView, onDelete, onThumb }: { ticket: LocalTicket; onView: () => void; onDelete: () => void; onThumb: (thumb: Blob | null) => void }) {
  async function askDelete() {
    if (await askConfirm({ title: "Ticket verwijderen?", message: "Hij staat alleen op dit toestel, dus weg is weg.", confirmLabel: "Verwijderen", cancelLabel: "Annuleren", destructive: true })) onDelete();
  }
  // The link opens the file itself (a URL costs nothing until it is opened); the list only ever draws the small copy.
  // Made in an effect, with the clean-up beside it: a URL made while rendering is revoked by a remount (React's strict mode
  // does one in development) and the picture stays broken.
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const made = URL.createObjectURL(ticket.blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [ticket.blob]);
  const isImage = ticket.contentType.startsWith("image/");
  const [thumbUrl, setThumbUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!ticket.thumb) {
      setThumbUrl(null);
      return;
    }
    const made = URL.createObjectURL(ticket.thumb);
    setThumbUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [ticket.thumb]);
  // A ticket saved before there were thumbnails gets its one now, a moment after the sheet has finished opening, so
  // decoding the picture never competes with that animation.
  useEffect(() => {
    if (!isImage || ticket.thumb !== undefined) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const thumb = await makeTicketThumbnail(ticket.blob);
      if (!cancelled) onThumb(thumb);
    }, 700);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isImage, ticket.thumb, ticket.blob]);

  const row = (
    <>
      {isImage && thumbUrl ? (
        <img loading="lazy" decoding="async" src={thumbUrl} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
      ) : isImage ? (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-sunken text-ink-3">
          <ImageIcon size={16} />
        </span>
      ) : (
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-sunken text-ink-3">
          <FileText size={16} />
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] font-semibold text-ink">{ticket.fileName || "Ticket"}</span>
        <span className="block text-[13px] text-ink-2">{formatBytes(ticket.size)}</span>
      </span>
    </>
  );

  return (
    <li className="flex min-h-[52px] items-center gap-3 px-5 py-2.5">
      {/* A picture opens over the whole screen; a PDF is left to the phone's own viewer. */}
      {isImage ? (
        <button type="button" onClick={onView} className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {row}
        </button>
      ) : (
        <a href={url} target="_blank" rel="noopener noreferrer" className="flex min-w-0 flex-1 items-center gap-3">
          {row}
        </a>
      )}
      <button type="button" onClick={() => void askDelete()} aria-label={`${ticket.fileName || "Ticket"} verwijderen`} className="icon-btn">
        <Trash2 size={16} />
      </button>
    </li>
  );
}

/** Opened from the Mijn ticket tile. Everything here lives in this browser's IndexedDB only —
 * never uploaded, never visible to anyone else, not even an admin. That also means it doesn't
 * follow you to another device, and a browser can clear it on its own (low on storage, a
 * reinstall) — worth keeping a copy somewhere else too for anything you can't afford to lose. */
export function TicketSheet({
  open, onClose, trip, poll, mineOnly,
}: { open: boolean; onClose: () => void; trip: Trip; poll?: TicketPoll | null; /** Only the member's own ticket, no vote (the Hub's shortcut). */ mineOnly?: boolean }) {
  const { me } = useMyNames();
  const [view, setView] = useState<"buy" | "mine">("mine");
  const savedTickets = useLocalTicketsStore((s) => s.items);
  const hasSavedTicket = savedTickets.some((t) => t.eventId === trip.id);
  const live = tripPhase(trip) === "live";
  // The choice opens first only while it is open and nobody needs a ticket yet; at the gate (the trip is on, or a ticket
  // is saved) people come here for their own ticket.
  useEffect(() => {
    if (open) setView(poll?.status === "open" && !live && !hasSavedTicket ? "buy" : "mine");
    // Decided when it opens (and the poll is there), not again when a ticket is added or an admin closes the poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, !!poll]);
  // The vote is a view of its own when there is one, or when an admin can start one.
  const hasBuy = !mineOnly && (!!poll || !!me?.is_admin);
  const shown = hasBuy ? view : "mine";
  // "Poll beheren": a step further in the same sheet. Once the poll is bought or gone there is nothing left to manage.
  const [managing, setManaging] = useState(false);
  useEffect(() => { if (!open) setManaging(false); }, [open]);
  const manage = managing && shown === "buy" && !!me?.is_admin && (poll?.status === "open" || poll?.status === "closed");
  const items = useLocalTicketsStore((s) => s.items);
  const add = useLocalTicketsStore((s) => s.add);
  const remove = useLocalTicketsStore((s) => s.remove);
  const setThumb = useLocalTicketsStore((s) => s.setThumb);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const mine = items.filter((t) => t.eventId === trip.id).sort((a, b) => b.createdAt - a.createdAt);
  const pictures = mine.filter((t) => t.contentType.startsWith("image/"));
  const hydrate = useLocalTicketsStore((s) => s.hydrate);
  const hydrated = useLocalTicketsStore((s) => s.hydrated);
  const [viewing, setViewing] = useState<string | null>(null);
  // "Ticket tonen" is pressed at the entrance: with a picture saved it goes straight to full screen, once per opening.
  const decided = useRef(false);
  useEffect(() => {
    if (!open) {
      decided.current = false;
      setViewing(null);
      return;
    }
    void hydrate();
    if (!hydrated || decided.current) return;
    decided.current = true;
    if (mineOnly && pictures.length > 0) setViewing(pictures[0].id);
    // Only on opening: a ticket added afterwards is not thrown over the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hydrated, mineOnly, hydrate]);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setError(null);
    const isAllowed = file.type.startsWith("image/") || file.type === "application/pdf";
    if (!isAllowed) {
      setError("Kies een foto (JPG, PNG, WebP) of een PDF.");
      return;
    }
    if (file.size > TICKET_MAX_BYTES) {
      setError(`Te groot: ${formatBytes(file.size)}. Maximaal 15 MB.`);
      return;
    }
    const result = await add(trip.id, file);
    if (!result) {
      setError("Opslaan is niet gelukt op dit toestel (mogelijk privénavigatie of te weinig opslagruimte).");
    }
    if (fileInput.current) fileInput.current.value = "";
  }

  return (
    <>
      <TripSheet
        open={open}
        onClose={onClose}
        title={manage ? "Poll beheren" : shown === "buy" ? "Ticketkeuze" : "Mijn ticket"}
        subtitle={trip.title}
        viewKey={manage ? "manage" : "ticket"}
        onBack={manage ? () => setManaging(false) : undefined}
        headerExtra={hasBuy && !manage ? (
          <Segmented
            label="Ticket"
            fill
            options={[{ value: "mine", label: "Mijn ticket" }, { value: "buy", label: poll && poll.status !== "open" ? <span className="inline-flex items-center gap-1.5 text-ink-3"><Lock size={12} aria-hidden /> Ticketkeuze</span> : "Ticketkeuze", ariaLabel: poll && poll.status !== "open" ? "Ticketkeuze, gesloten" : undefined }]}
            value={shown}
            onChange={setView}
          />
        ) : undefined}
        footer={shown === "mine" && (
          <label htmlFor="ticket-file" className={`${mine.length === 0 ? "btn-primary" : "btn-soft"} flex w-full cursor-pointer items-center justify-center px-4`}>
            {mine.length === 0 ? "Ticket toevoegen" : "Nog een ticket"}
          </label>
        )}
      >
        {shown === "buy" && (
          <>
            {(poll?.status === "open" || poll?.status === "closed") && (manage
              ? <TicketPollManage trip={trip} poll={poll} onDone={() => setManaging(false)} />
              : <TicketVoteView trip={trip} poll={poll} onManage={() => setManaging(true)} />)}
            {poll?.status === "bought" && <TicketBoughtView trip={trip} poll={poll} />}
            {!poll && <StartTicketVote trip={trip} />}
          </>
        )}
        {shown === "mine" && (
          <>
            <input
              ref={fileInput}
              id="ticket-file"
              type="file"
              accept={TICKET_ACCEPT}
              className="sr-only"
              onChange={(e) => void handleFile(e.target.files?.[0])}
            />
            {mine.length > 0 && (
              <SheetRows label="Bewaarde tickets" className="mb-4">
                {mine.map((t) => (
                  <TicketRow key={t.id} ticket={t} onView={() => setViewing(t.id)} onDelete={() => remove(t.id)} onThumb={(thumb) => setThumb(t.id, thumb)} />
                ))}
              </SheetRows>
            )}
            <p className="text-[15px] leading-relaxed text-ink-2">
              {mine.length === 0 && "Bewaar hier een foto of pdf van je ticket. "}Alleen jij ziet hem: hij blijft op dit toestel.
            </p>
            {error && <p className="field-error" role="alert">{error}</p>}
          </>
        )}
      </TripSheet>
      {viewing && <TicketViewer tickets={pictures} startId={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}
