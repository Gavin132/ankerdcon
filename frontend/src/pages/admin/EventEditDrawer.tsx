import { errorText } from "../../utils/errorText";
import { useState, useRef } from "react";
import { useForm, Controller, type FieldErrors } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Plus,
  X as XIcon,
  Upload,
  Link2,
  ChevronDown,
} from "lucide-react";
import type { TicketType, Event, EventDay } from "../../types";
import {
  useAdminCreateEvent,
  useAdminUpdateEvent,
  useAdminCreateEventDay,
  useAdminUpdateEventDay,
  useAdminDeleteEventDay,
  useAdminMoveEvent,
  useAdminRemoveEventParticipant,
  useAdminEventGroups,
} from "../../hooks/useAdmin";
import { UserAvatar } from "../../components/common/UserAvatar";
import { ClosedRow } from "../../components/trip/ClosedRow";
import { SheetRows } from "../../components/trip/SheetRow";
import { AdminDrawer } from "./AdminDrawer";
import { toast } from "../../store/toast.store";
import { F, L, CHECK_ROW } from "./styles";
import { EVENT_TYPE_LABEL } from "./constants";
import { OptionalMark } from "../../components/common/OptionalMark";
import { ToggleRow } from "../../components/common/ToggleRow";
import { LocationSearchInput } from "../../components/common/LocationSearchInput";
import { uploadEventCoverImage } from "../../services/storage.service";
import { changedFields } from "./eventPayload";
import { DrawerFooter } from "./components/DrawerFooter";
import { askConfirm } from "../../store/confirm.store";
import { countOf, formatAmount, formatDate } from "../../utils/format";
import { parseEventDate, toDateKey } from "../../utils/date";
import { fullLink } from "../../utils/paymentLink";
import { BAD_PRICE, parsePrice } from "../../utils/price";

const optStr = z.preprocess((v) => (v == null ? "" : v), z.string());
// "www.dokomi.de" is what people type; the https is added for them.
const optUrl = z.preprocess(
  (v) => (typeof v === "string" ? fullLink(v) : ""),
  z.string().url("Dit is geen link. Plak het hele adres, zoals https://dokomi.de.").or(z.literal("")),
);

const eventSchema = z.object({
  event_name: z.string().min(1, "Naam is verplicht"),
  event_group_id: optStr,
  is_hotel: z.boolean().optional(),
  event_type: z.union([z.literal("con"), z.literal("gathering"), z.literal("concert"), z.literal("")]).optional(),
  hotel_location: optStr,
  hotel_location_maps_url: optUrl,
  hotel_info: optStr,
  hotel_booking_name: optStr,
  image_url: optUrl,
  description: optStr,
  location: optStr,
  location_maps_url: optUrl,
  website: optUrl,
  ticket_url: optUrl,
  ticket_sale_start: optStr,
  locker_info: optStr,
  parking_info: optStr,
  special_instructions: optStr,
  what_to_bring: optStr,
});
type EventForm = z.infer<typeof eventSchema>;

/** An emptied field is `null`, not `undefined`: JSON drops that, and the server would leave the old value. */
function eventPayload(values: EventForm, ticketTypes: TicketType[]) {
  const strip = (v: string | undefined) => v || null;
  return {
    event_name: values.event_name,
    is_hotel: values.is_hotel,
    event_type: values.event_type || null,
    hotel_location: strip(values.hotel_location),
    hotel_location_maps_url: strip(values.hotel_location_maps_url),
    hotel_info: strip(values.hotel_info),
    hotel_booking_name: strip(values.hotel_booking_name),
    event_group_id: strip(values.event_group_id),
    image_url: strip(values.image_url),
    description: strip(values.description),
    location: strip(values.location),
    location_maps_url: strip(values.location_maps_url),
    website: strip(values.website),
    ticket_url: strip(values.ticket_url),
    ticket_sale_start: strip(values.ticket_sale_start),
    locker_info: strip(values.locker_info),
    parking_info: strip(values.parking_info),
    special_instructions: strip(values.special_instructions),
    what_to_bring: strip(values.what_to_bring),
    ticket_types: ticketTypes,
  };
}

// ── Days section (inside the drawer, existing events only) ────────────────────

function DaysSection({ eventId, days }: { eventId: string; days: EventDay[] }) {
  const createDay = useAdminCreateEventDay();
  const updateDay = useAdminUpdateEventDay();
  const deleteDay = useAdminDeleteEventDay();
  const moveEvent = useAdminMoveEvent();
  const removeParticipant = useAdminRemoveEventParticipant();
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  const [newDate, setNewDate] = useState("");
  const [newHasCon, setNewHasCon] = useState(true);
  /** The day (or "all") that is getting another date, and that date. */
  const [moving, setMoving] = useState<string | null>(null);
  const [toDate, setToDate] = useState("");

  const sorted = [...days].sort(
    (a, b) => (parseEventDate(a.date)?.getTime() ?? 0) - (parseEventDate(b.date)?.getTime() ?? 0),
  );

  async function handleAddDay() {
    if (!newDate) {
      toast("error", "Kies eerst een datum.");
      return;
    }
    try {
      await createDay.mutateAsync({ eventId, payload: { date: newDate, has_con: newHasCon } });
      toast("success", "Dag toegevoegd.");
      setNewDate("");
      setNewHasCon(true);
    } catch (e) {
      toast("error", errorText(e, "Kon dag niet toevoegen."));
    }
  }

  const keyOf = (day: EventDay) => { const d = parseEventDate(day.date); return d ? toDateKey(d) : ""; };
  function startMove(id: string, from: string) {
    setMoving(moving === id ? null : id);
    setToDate(from);
  }

  async function handleMove() {
    const day = sorted.find((d) => d.id === moving);
    const from = keyOf(day ?? sorted[0]);
    if (!toDate || toDate === from) {
      toast("error", "Kies een andere datum.");
      return;
    }
    const going = new Set((day ? [day] : sorted).flatMap((d) => d.participants)).size;
    const ok = await askConfirm({
      title: day || sorted.length === 1 ? `Verplaatsen naar ${formatDate(toDate)}?` : `Begint dan op ${formatDate(toDate)}?`,
      message: `Aanmeldingen, ritten, activiteiten en kamers blijven staan en gaan mee naar de nieuwe datum.${going > 0 ? ` ${countOf(going, "persoon krijgt", "mensen krijgen")} een bericht.` : ""}`,
      confirmLabel: "Verplaatsen",
      cancelLabel: "Annuleren",
    });
    if (!ok) return;
    try {
      if (day) await updateDay.mutateAsync({ dayId: day.id, payload: { date: toDate } });
      else await moveEvent.mutateAsync({ eventId, firstDate: toDate });
      toast("success", day ? "Dag verplaatst." : "Evenement verplaatst.");
      setMoving(null);
    } catch (e) {
      toast("error", errorText(e, "Verplaatsen lukte niet. Probeer het opnieuw."));
    }
  }

  const moveForm = (label: string) => (
    <div className="flex items-end gap-2 pb-2">
      <div className="min-w-0 flex-1">
        <label className={L} htmlFor="move-to">{label}</label>
        <input id="move-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className={F} />
      </div>
      <button type="button" onClick={() => void handleMove()} disabled={updateDay.isPending || moveEvent.isPending} className="btn-primary shrink-0 px-4">Verplaatsen</button>
    </div>
  );

  async function handleToggleCon(day: EventDay) {
    try {
      await updateDay.mutateAsync({ dayId: day.id, payload: { has_con: !day.has_con } });
    } catch (e) {
      toast("error", errorText(e, "Kon dag niet bijwerken."));
    }
  }

  async function handleDeleteDay(day: EventDay) {
    // Rides, meals and sign-ups hang on a day, so this one asks first.
    const ok = await askConfirm({
      title: "Dag verwijderen?",
      message: `${formatDate(day.date)} wordt verwijderd${day.participants.length > 0 ? `, met ${countOf(day.participants.length, "aanmelding", "aanmeldingen")}` : ""}. Staan er nog ritten of activiteiten op deze dag, dan kan het niet: haal die eerst weg. Andere datum? Kies dan Verplaatsen.`,
      confirmLabel: "Verwijderen",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteDay.mutateAsync(day.id);
      toast("success", "Dag verwijderd.");
    } catch (e) {
      toast("error", errorText(e, "Kon dag niet verwijderen."));
    }
  }

  async function handleRemoveParticipant(dayId: string, name: string) {
    const ok = await askConfirm({ title: `${name} afmelden?`, message: "Alleen voor deze dag.", confirmLabel: "Afmelden", cancelLabel: "Annuleren", destructive: true });
    if (!ok) return;
    try {
      await removeParticipant.mutateAsync({ dayId, participant: name });
    } catch (e) {
      toast("error", errorText(e, "Kon deelnemer niet verwijderen."));
    }
  }

  return (
    <div className="space-y-4">
      {sorted.length > 0 && (
        <ul className="divide-y divide-line">
          {sorted.map((day) => (
            <li key={day.id} className="py-2 first:pt-0">
              <div className="flex min-h-11 items-center gap-3">
                <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{formatDate(day.date)}</span>
                {sorted.length > 1 && (
                  <button type="button" onClick={() => startMove(day.id, keyOf(day))} aria-expanded={moving === day.id} aria-label={`Dag ${formatDate(day.date)} verplaatsen`} className="hit-area text-[13px] font-semibold text-brand-text hover:underline">
                    Verplaatsen
                  </button>
                )}
                <button type="button" onClick={() => handleDeleteDay(day)} disabled={deleteDay.isPending} aria-label={`Dag ${formatDate(day.date)} verwijderen`} className="hit-area text-[13px] font-semibold text-bad hover:underline">
                  Verwijderen
                </button>
              </div>
              {moving === day.id && moveForm("Nieuwe datum")}
              <div className="flex items-center justify-between gap-3">
                <label className={CHECK_ROW}>
                  <input type="checkbox" checked={day.has_con} onChange={() => handleToggleCon(day)} className="cb" />
                  Con
                </label>
                {day.participants.length > 0 && (
                  <button type="button" onClick={() => setExpandedDay(expandedDay === day.id ? null : day.id)} aria-expanded={expandedDay === day.id} className="flex min-h-11 items-center gap-1.5 text-[13px] text-ink-2 hover:text-ink">
                    {countOf(day.participants.length, "aanmelding", "aanmeldingen")}
                    <ChevronDown size={14} className={`transition-transform ${expandedDay === day.id ? "rotate-180" : ""}`} />
                  </button>
                )}
              </div>
              {expandedDay === day.id && day.participants.map((p) => (
                <div key={p} className="flex min-h-11 items-center gap-2.5">
                  <UserAvatar name={p} className="h-7 w-7 text-[9px]" />
                  <span className="min-w-0 flex-1 truncate text-[15px] text-ink">{p}</span>
                  <button type="button" onClick={() => void handleRemoveParticipant(day.id, p)} disabled={removeParticipant.isPending} aria-label={`${p} afmelden voor deze dag`} className="hit-area text-[13px] font-semibold text-bad hover:underline">Afmelden</button>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
      {sorted.length > 0 && (
        <div>
          {moving === "all" && moveForm(sorted.length > 1 ? "Nieuwe eerste dag" : "Nieuwe datum")}
          <button type="button" onClick={() => startMove("all", keyOf(sorted[0]))} aria-expanded={moving === "all"} className="btn-soft w-full">
            {moving === "all" ? "Toch niet verplaatsen" : "Hele evenement verplaatsen"}
          </button>
        </div>
      )}
      <div>
        <label className={L} htmlFor="new-day">Nieuwe dag</label>
        <div className="flex items-center gap-3">
          <input id="new-day" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} className={`${F} min-w-0 flex-1`} />
          <label className={`${CHECK_ROW} shrink-0`}>
            <input type="checkbox" checked={newHasCon} onChange={(e) => setNewHasCon(e.target.checked)} className="cb" />
            Con
          </label>
        </div>
        <button type="button" onClick={() => void handleAddDay()} disabled={createDay.isPending} className="btn-soft mt-3 w-full">Dag toevoegen</button>
        <p className="field-hint">Zonder vinkje bij Con is het een dag om te reizen of in het hotel te zijn. Wie al is aangemeld krijgt een bericht, en meldt zich zelf voor deze dag aan.</p>
      </div>
    </div>
  );
}

// ── Event drawer ──────────────────────────────────────────────────────────────

export function EventEditDrawer({
  event,
  days,
  onClose,
  onCreated,
  onRemove,
}: {
  event: Event | "new" | null;
  days: EventDay[];
  onClose: () => void;
  onCreated: (event: Event) => void;
  /** Left out on the event's own page, where deleting is under Meer. */
  onRemove?: (event: Event) => void;
}) {
  const createMutation = useAdminCreateEvent();
  const updateMutation = useAdminUpdateEvent();
  const { data: eventGroups = [] } = useAdminEventGroups();
  const isEdit = event !== null && event !== "new";
  const editEvent = event !== null && event !== "new" ? event : null;
  const open = event !== null;

  const initialTicketTypes = useRef<TicketType[]>(isEdit ? (event.ticket_types ?? []) : []);
  const [ticketTypes, setTicketTypes] = useState<TicketType[]>(initialTicketTypes.current);
  const [ttTitle, setTtTitle] = useState("");
  const [ttPrice, setTtPrice] = useState("");

  const [imageUploading, setImageUploading] = useState(false);
  const [imageUrlMode, setImageUrlMode] = useState(false);
  const [imageDragOver, setImageDragOver] = useState(false);
  const imageFileRef = useRef<HTMLInputElement>(null);

  function addTicketType() {
    const price = parsePrice(ttPrice);
    if (!ttTitle.trim() || price === null) {
      toast("error", price === null ? BAD_PRICE : "Geef het ticket een naam.");
      return;
    }
    setTicketTypes((prev) => [...prev, { title: ttTitle.trim(), price }]);
    setTtTitle("");
    setTtPrice("");
  }

  const {
    register,
    control,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isDirty, defaultValues: opened },
  } = useForm<EventForm>({
    resolver: zodResolver(eventSchema),
    defaultValues: {
      event_name: isEdit ? event.event_name : "",
      event_group_id: isEdit ? (event.event_group_id ?? "") : "",
      is_hotel: isEdit ? event.is_hotel : false,
      event_type: isEdit ? (event.event_type ?? "") : "",
      hotel_location: isEdit ? (event.hotel_location ?? "") : "",
      hotel_location_maps_url: isEdit ? (event.hotel_location_maps_url ?? "") : "",
      hotel_info: isEdit ? (event.hotel_info ?? "") : "",
      hotel_booking_name: isEdit ? (event.hotel_booking_name ?? "") : "",
      image_url: isEdit ? (event.image_url ?? "") : "",
      description: isEdit ? (event.description ?? "") : "",
      location: isEdit ? (event.location ?? "") : "",
      location_maps_url: isEdit ? (event.location_maps_url ?? "") : "",
      website: isEdit ? (event.website ?? "") : "",
      ticket_url: isEdit ? (event.ticket_url ?? "") : "",
      ticket_sale_start: isEdit ? (event.ticket_sale_start ?? "") : "",
      locker_info: isEdit ? (event.locker_info ?? "") : "",
      parking_info: isEdit ? (event.parking_info ?? "") : "",
      special_instructions: isEdit ? (event.special_instructions ?? "") : "",
      what_to_bring: isEdit ? (event.what_to_bring ?? "") : "",
    },
  });

  // A new event goes on with its days once it is saved.
  const [row, setRow] = useState<string | null>(isEdit && days.length === 0 ? "days" : null);
  const toggleRow = (key: string) => setRow((now) => (now === key ? null : key));
  const practical = [watch("parking_info"), watch("special_instructions"), watch("what_to_bring"), watch("locker_info")].filter(Boolean).length;

  /** The field that is wrong may be in a closed row: open it. */
  function showError(wrong: FieldErrors<EventForm>) {
    if (wrong.location_maps_url) setRow("place");
    else if (wrong.hotel_location_maps_url) setRow("hotel");
    else if (wrong.website || wrong.ticket_url) setRow("tickets");
    else if (wrong.image_url) setRow("cover");
    toast("error", wrong.event_name ? "Geef het evenement een naam." : "Een van de links klopt niet.");
  }

  async function onSubmit(values: EventForm) {
    const cleaned = eventPayload(values, ticketTypes);
    try {
      if (isEdit) {
        // Only what was changed here: another admin may have saved the rest of it in the meantime.
        const changed = changedFields(eventPayload(opened as EventForm, initialTicketTypes.current), cleaned);
        if (Object.keys(changed).length > 0) await updateMutation.mutateAsync({ id: event.id, ...changed });
        toast("success", "Evenement bijgewerkt.");
      } else {
        const created = await createMutation.mutateAsync(cleaned);
        toast("success", `${values.event_name} aangemaakt. Voeg nu de dagen toe.`);
        onCreated(created);
        return;
      }
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon evenement niet opslaan."));
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending || imageUploading;
  const currentImageUrl = watch("image_url");
  const isHotel = watch("is_hotel");
  const ticketTypesDirty = JSON.stringify(ticketTypes) !== JSON.stringify(initialTicketTypes.current);
  const dirty = isDirty || ticketTypesDirty || !!ttTitle.trim();

  async function handleImageFile(file: File) {
    if (!file.type.startsWith("image/")) {
      toast("error", "Alleen afbeeldingen zijn toegestaan.");
      return;
    }
    setImageUploading(true);
    try {
      const url = await uploadEventCoverImage(file);
      setValue("image_url", url, { shouldValidate: true, shouldDirty: true });
    } catch (err) {
      console.error("[event-cover upload]", err);
      toast("error", "Afbeelding kon niet worden geüpload. Probeer het opnieuw.");
    } finally {
      setImageUploading(false);
    }
  }

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={dirty}
      title={isEdit ? "Evenement wijzigen" : "Nieuw evenement"}
      subtitle={isEdit ? event.event_name : undefined}
      footer={
        <DrawerFooter
          formId="event-form"
          isPending={isPending}
          isEdit={isEdit}
        />
      }
      remove={isEdit && onRemove ? { label: "Evenement verwijderen", title: `${event.event_name} verwijderen?`, message: "Het evenement en alle dagen verdwijnen voor iedereen. Wie was aangemeld krijgt een bericht. Staan er nog ritten, activiteiten of uitgaven op, dan kan het niet: haal die eerst weg. Dit kan niet ongedaan worden gemaakt.", onConfirm: () => onRemove(event) } : undefined}
    >
      <form
        id="event-form"
        onSubmit={handleSubmit(onSubmit, showError)}
      >
        <div className="space-y-4">
          <div>
            <label className={L} htmlFor="event-name">Naam</label>
            <input id="event-name" {...register("event_name")} className={`${F} ${errors.event_name ? "input-invalid" : ""}`} placeholder="DoKomi 2027" />
          </div>
          <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={L} htmlFor="ev-event_group_id">Groep</label>
            <select id="ev-event_group_id" {...register("event_group_id")} className={F}>
              <option value="">Geen</option>
              {eventGroups.map((g) => (
                <option key={g.id} value={g.name}>{g.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={L} htmlFor="ev-event_type">Soort</label>
            <select id="ev-event_type" {...register("event_type")} className={F}>
              <option value="">Geen</option>
              {Object.entries(EVENT_TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </div>
          </div>
        </div>

        {/* Everything else is a row with its answer; one is open at a time and the fields stay mounted. */}
        <SheetRows className="mt-5" label="Gegevens">
          <ClosedRow label="Dagen" answer={!isEdit ? "Na het opslaan" : days.length > 0 ? countOf(days.length, "dag", "dagen") : undefined} open={row === "days"} onToggle={() => toggleRow("days")}>
            {editEvent
              ? <DaysSection eventId={editEvent.id} days={days} />
              : <p className="text-[15px] text-ink-2">Sla het evenement eerst op. Daarna voeg je hier de dagen toe.</p>}
          </ClosedRow>
          <ClosedRow label="Locatie" answer={watch("location") || undefined} open={row === "place"} onToggle={() => toggleRow("place")}>
          <div>
            <label className={L}>Locatie</label>
            <Controller
              name="location"
              control={control}
              render={({ field }) => (
                <LocationSearchInput
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  inputClassName={F}
                  placeholder="Zoek locatie of adres…"
                />
              )}
            />
          </div>
          <div>
            <label className={L} htmlFor="ev-location_maps_url">Google Maps-link <OptionalMark /></label>
            <input id="ev-location_maps_url" {...register("location_maps_url")} className={F} placeholder="https://maps.app.goo.gl/…" />
            <p className="field-hint">Alleen nodig als de kaart de verkeerde plek vindt.</p>
          </div>
          </ClosedRow>
          <ClosedRow label="Hotel" answer={isHotel ? watch("hotel_location") || "Ja" : "Nee"} open={row === "hotel"} onToggle={() => toggleRow("hotel")}>
          <ToggleRow
            plain
            label="Er is een hotel"
            checked={!!isHotel}
            onChange={() => setValue("is_hotel", !isHotel, { shouldDirty: true })}
          />
          {isHotel && (
            <div>
              <label className={L}>Hotellocatie</label>
              <Controller
                name="hotel_location"
                control={control}
                render={({ field }) => (
                  <LocationSearchInput
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    inputClassName={F}
                    placeholder="Zoek hotelnaam of adres…"
                  />
                )}
              />
            </div>
          )}
          {isHotel && (
            <div>
              <label className={L} htmlFor="ev-hotel_location_maps_url">Google Maps-link hotel <OptionalMark /></label>
              <input id="ev-hotel_location_maps_url" {...register("hotel_location_maps_url")} className={F} placeholder="https://maps.app.goo.gl/…" />
              <p className="field-hint">Alleen nodig als de kaart de verkeerde plek vindt.</p>
            </div>
          )}
          {isHotel && (
            <div>
              <label htmlFor="hotel-booking-name" className={L}>Geboekt op naam van <OptionalMark /></label>
              <input id="hotel-booking-name" {...register("hotel_booking_name")} className={F} maxLength={120} placeholder="Bijv. S. de Vries, nummer 48213" />
              <p className="field-hint">Wat je aan de balie zegt. Iedereen ziet dit bij Hotel, onder het adres.</p>
            </div>
          )}
          {isHotel && (
            <div>
              <label className={L} htmlFor="ev-hotel_info">Hotelinfo</label>
              <textarea
                id="ev-hotel_info" {...register("hotel_info")}
                rows={3}
                className={`${F} resize-none`}
                placeholder="Bijv. inchecktijd vanaf 15:00, code voor de kluisjes, ontbijt inbegrepen…"
              />
            </div>
          )}
          </ClosedRow>
          <ClosedRow label="Tickets en links" answer={ticketTypes.length > 0 ? countOf(ticketTypes.length, "ticketsoort", "ticketsoorten") : watch("ticket_url") || watch("website") ? "Ingevuld" : undefined} open={row === "tickets"} onToggle={() => toggleRow("tickets")}>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={L} htmlFor="ev-website">Website</label>
              <input id="ev-website" {...register("website")} className={F} placeholder="https://…" />
              {errors.website && (
                <p className="field-error">{errors.website.message}</p>
              )}
            </div>
            <div>
              <label className={L} htmlFor="ev-ticket_url">Ticketlink</label>
              <input id="ev-ticket_url" {...register("ticket_url")} className={F} placeholder="https://…" />
              {errors.ticket_url && (
                <p className="field-error">{errors.ticket_url.message}</p>
              )}
            </div>
          </div>
          <div>
            <label className={L} htmlFor="ev-ticket_sale_start">Ticketverkoop start</label>
            <input
              id="ev-ticket_sale_start" {...register("ticket_sale_start")}
              type="datetime-local"
              className={F}
            />
          </div>

          <div>
            <label className={L}>Ticketsoorten</label>
            {ticketTypes.length > 0 && (
              <div className="mb-3 space-y-1.5">
                {ticketTypes.map((tt, i) => (
                  <div
                    key={i}
                    className="flex items-center gap-3"
                  >
                    <span className="flex-1 text-sm font-medium text-ink">{tt.title}</span>
                    <span className="font-mono text-sm font-semibold tabular-nums text-ink">
                      {formatAmount(tt.price)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTicketTypes((p) => p.filter((_, idx) => idx !== i))}
                      aria-label={`Tickettype ${tt.title} verwijderen`}
                      className="icon-btn text-ink-3 hover:!bg-bad-soft hover:!text-bad"
                    >
                      <XIcon size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={ttTitle}
                onChange={(e) => setTtTitle(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTicketType())}
                className="input-field min-w-0 flex-1"
                aria-label="Naam van het ticket"
                placeholder="Dagticket"
              />
              <div className="relative w-28 shrink-0">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-3">
                  €
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  aria-label="Prijs"
                  value={ttPrice}
                  onChange={(e) => setTtPrice(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addTicketType())}
                  className="input-field pl-7 pr-3"
                  placeholder="89,50"
                />
              </div>
              <button
                type="button"
                onClick={addTicketType}
                aria-label="Tickettype toevoegen"
                className="btn-soft w-11 shrink-0 self-center !px-0 lg:w-10"
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
          </ClosedRow>
          <ClosedRow label="Omslag en beschrijving" answer={currentImageUrl || watch("description") ? "Ingevuld" : undefined} open={row === "cover"} onToggle={() => toggleRow("cover")}>
          <div>
            <div className="flex items-center justify-between">
              <label className={`${L} !mb-0`}>Omslagafbeelding</label>
              <button
                type="button"
                onClick={() => setImageUrlMode((v) => !v)}
                className="hit-area flex items-center gap-1 text-xs text-ink-3 hover:text-brand-text transition-colors"
              >
                {imageUrlMode
                  ? <><Upload size={14} /> Upload</>
                  : <><Link2 size={14} /> URL invoeren</>}
              </button>
            </div>

            <input type="hidden" {...register("image_url")} />

            {imageUrlMode ? (
              <input
                className={F}
                placeholder="https://…"
                value={currentImageUrl ?? ""}
                onChange={(e) => setValue("image_url", e.target.value, { shouldValidate: true, shouldDirty: true })}
              />
            ) : (
              <>
                <input
                  ref={imageFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImageFile(file);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => imageFileRef.current?.click()}
                  onDragOver={(e) => { e.preventDefault(); setImageDragOver(true); }}
                  onDragLeave={() => setImageDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setImageDragOver(false);
                    const file = e.dataTransfer.files[0];
                    if (file) handleImageFile(file);
                  }}
                  disabled={imageUploading}
                  className={`w-full rounded-xl border-1.5 border-dashed px-4 py-5 text-center transition-colors ${
                    imageDragOver
                      ? "border-brand-text bg-brand-soft"
                      : "border-line bg-paper hover:border-ink-3 hover:bg-sunken"
                  } disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  {imageUploading ? (
                    <p className="text-xs text-ink-3">Uploaden…</p>
                  ) : (
                    <>
                      <Upload size={16} className="mx-auto mb-1.5 text-ink-3" />
                      <p className="text-xs font-medium text-ink-3">Kies een afbeelding</p>
                      <p className="text-xs text-ink-3 mt-0.5">PNG, JPG, WebP · liggend formaat aanbevolen</p>
                    </>
                  )}
                </button>
              </>
            )}

            {errors.image_url && (
              <p className="field-error">{errors.image_url.message}</p>
            )}

            {currentImageUrl && (
              <div className="mt-2 relative rounded-xl overflow-hidden border border-line">
                <img loading="lazy" decoding="async" src={currentImageUrl} alt="Voorbeeld" className="w-full h-28 object-cover" />
                <button
                  type="button"
                  onClick={() => setValue("image_url", "", { shouldValidate: true, shouldDirty: true })}
                  aria-label="Afbeelding verwijderen"
                  className="icon-btn absolute right-1.5 top-1.5 !h-8 !w-8 bg-hero/70 !text-hero-ink hover:!bg-hero"
                >
                  <XIcon size={14} />
                </button>
              </div>
            )}
          </div>
          <div>
            <label className={L} htmlFor="ev-description">Beschrijving</label>
            <textarea
              id="ev-description" {...register("description")}
              rows={3}
              className={`${F} resize-none`}
              placeholder="Korte beschrijving van het evenement…"
            />
          </div>
          </ClosedRow>
          <ClosedRow label="Praktische info" answer={practical > 0 ? countOf(practical, "onderwerp", "onderwerpen") : undefined} open={row === "info"} onToggle={() => toggleRow("info")}>
          <div>
            <label className={L} htmlFor="ev-parking_info">Parkeerinformatie</label>
            <textarea
              id="ev-parking_info" {...register("parking_info")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="Parkeerplaats P1, bereikbaar via afslag 5…"
            />
          </div>
          <div>
            <label className={L} htmlFor="ev-special_instructions">Speciale instructies</label>
            <textarea
              id="ev-special_instructions" {...register("special_instructions")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="Neem afslag 5 voor de snelste route…"
            />
          </div>
          <div>
            <label className={L} htmlFor="ev-what_to_bring">Wat meenemen</label>
            <textarea
              id="ev-what_to_bring" {...register("what_to_bring")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="ID, tickets, poncho, zonnebrandcrème…"
            />
          </div>
          <div>
            <label className={L} htmlFor="ev-locker_info">Kluisjes</label>
            <textarea
              id="ev-locker_info" {...register("locker_info")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="Locatie, afmeting, kosten…"
            />
          </div>
          </ClosedRow>
        </SheetRows>
      </form>
    </AdminDrawer>
  );
}
