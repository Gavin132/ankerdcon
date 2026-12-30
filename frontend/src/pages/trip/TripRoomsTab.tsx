import { forwardRef, useState } from "react";
import { BedDouble, Plus, Layers, Pencil, Trash2, X, ChevronDown, ChevronUp, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import {
  useHotelRooms,
  useCreateHotelRoom,
  useUpdateHotelRoom,
  useBulkCreateHotelRooms,
  useAssignHotelRoom,
  useLeaveHotelRoom,
} from "../../hooks/useCalendar";
import { useAdminDeleteHotelRoom } from "../../hooks/useAdmin";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useUsers, useCurrentUser, useMyNames } from "../../hooks/useUsers";
import { UserAvatar } from "../../components/common/UserAvatar";
import { AvatarStack } from "../../components/common/AvatarStack";
import { EmptyState } from "../../components/common/EmptyState";
import { NamePicker } from "../../components/common/NamePicker";
import { TripSheet } from "../../components/trip/TripSheet";
import { SheetSection } from "../../components/trip/SheetSection";
import { OptionalMark } from "../../components/common/OptionalMark";
import { Button } from "../../components/common/Button";
import { ApiError } from "../../lib/api/client";
import { toast } from "../../store/toast.store";
import { askConfirm } from "../../store/confirm.store";
import { HotelAddress, HotelBooking, HotelNotes, stayRange } from "../../components/event/HotelInfoCard";
import { tripInfo, tripRoomGaps, tripRoomSummary } from "../../utils/trips";
import { groupPeople } from "../../utils/people";
import {
  duplicateNotice,
  joinNames,
  moveHint,
  otherRoomsOf,
  peopleInOtherRooms,
  peopleInSeveralRooms,
  roomHeading,
  roomLabel,
  roomMoveMessage,
  type RoomDuplicate,
} from "../../utils/rooms";
import { roomCreatePayload, roomEditPayload, type RoomFormValues } from "../../utils/roomForm";
import { useTrip } from "./tripContext";
import type { HotelRoom, User } from "../../types";

// ── Room form modal ────────────────────────────────────────────────────────────

function RoomModal({
  open,
  onClose,
  room,
  eventId,
  userNames,
  rooms,
  users,
}: {
  open: boolean;
  onClose: () => void;
  room: HotelRoom | null; // null = create mode
  eventId: string;
  userNames: string[];
  /** Every room of the hotel and every member: who is picked and already sleeps elsewhere is moved, and the form says so. */
  rooms: HotelRoom[];
  users: User[];
}) {
  const isEdit = room !== null;
  const createRoom = useCreateHotelRoom();
  const updateRoom = useUpdateHotelRoom();

  const [values, setValues] = useState<RoomFormValues>({
    name: room?.name ?? "",
    room_number: room?.room_number ?? "",
    floor: room?.floor ?? "",
    instructions: room?.instructions ?? "",
    capacity: room?.capacity != null ? String(room.capacity) : "",
    occupants: room?.occupants ?? [],
  });

  const isPending = createRoom.isPending || updateRoom.isPending;
  // A person sleeps in one room: whoever is picked and sleeps in another room now is moved here.
  const movingHere = moveHint(peopleInOtherRooms(values.occupants, rooms, users, room?.id ?? null));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const number = values.room_number.trim();
    const name = values.name.trim() || (number ? `Kamer ${number}` : "Kamer");
    try {
      let moved;
      if (isEdit) {
        ({ moved } = await updateRoom.mutateAsync({ eventId, roomId: room.id, payload: roomEditPayload(values, !!room.name) }));
        toast("success", `${name} bijgewerkt.`);
      } else {
        ({ moved } = await createRoom.mutateAsync({
          eventId,
          payload: roomCreatePayload(values),
        }));
        toast("success", `${name} aangemaakt.`);
      }
      const movedText = roomMoveMessage(moved, values.room_number.trim() || null);
      if (movedText) toast("info", movedText);
      onClose();
    } catch (err) {
      // A refusal that says what is wrong ("more people than beds", "unknown member") is shown as it is.
      toast("error", err instanceof ApiError && err.status === 400 ? err.message : "Kon kamer niet opslaan.");
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      stacked
      guard
      title={isEdit ? `${room.name || (room.room_number ? `Kamer ${room.room_number}` : "Kamer")} bewerken` : "Nieuwe kamer"}
      subtitle={isEdit ? "Pas de kamerdetails aan" : "Vul in wat je weet, de rest kan later"}
      footer={
        <Button type="submit" form="room-form" loading={isPending} className="w-full">
          <BedDouble size={16} />
          {isEdit ? "Opslaan" : "Kamer aanmaken"}
        </Button>
      }
    >
      <form id="room-form" onSubmit={handleSubmit}>
        <SheetSection className="space-y-4">
        <div>
          <label className="field-label">
            Naam van de kamer <OptionalMark />
          </label>
          <input
            className="input-field"
            placeholder="bijv. de knuffelkamer"
            aria-label="Naam van de kamer"
            maxLength={40} value={values.name}
            onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="field-label">
              Kamernummer
            </label>
            <input
              className="input-field"
              placeholder="bijv. 101"
              maxLength={30} value={values.room_number}
              onChange={(e) => setValues((v) => ({ ...v, room_number: e.target.value }))}
              autoFocus
            />
          </div>
          <div>
            <label className="field-label">
              Slaapplaatsen
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              className="input-field"
              placeholder="bijv. 2"
              value={values.capacity}
              onChange={(e) => setValues((v) => ({ ...v, capacity: e.target.value }))}
            />
          </div>
        </div>

        <div>
          <label className="field-label">
            Verdieping <OptionalMark />
          </label>
          <input
            className="input-field"
            placeholder="2e verdieping"
            maxLength={30} value={values.floor}
            onChange={(e) => setValues((v) => ({ ...v, floor: e.target.value }))}
          />
        </div>

        <div>
          <label className="field-label">
            Routebeschrijving / instructies <OptionalMark />
          </label>
          <textarea
            className="input-field resize-none"
            rows={3}
            placeholder="Bijv. Neem lift A naar verdieping 3, dan links de gang in…"
            maxLength={1000} value={values.instructions}
            onChange={(e) => setValues((v) => ({ ...v, instructions: e.target.value }))}
          />
        </div>
        </SheetSection>

        <SheetSection>
        <div>
          <label className="field-label">
            Bewoners <OptionalMark />
          </label>
          <NamePicker
            multiple
            options={userNames}
            value={values.occupants}
            onChange={(names) => setValues((v) => ({ ...v, occupants: names }))}
            color="sky"
          />
          {movingHere && <p className="mt-1.5 text-[12.5px] leading-snug text-ink-3">{movingHere}</p>}
        </div>
        </SheetSection>
      </form>
    </TripSheet>
  );
}

// ── Bulk room creation modal ─────────────────────────────────────────────────

interface RoomBatchDraft {
  count: string;
  capacity: string;
}

function BulkRoomModal({
  open,
  onClose,
  eventId,
}: {
  open: boolean;
  onClose: () => void;
  eventId: string;
}) {
  const bulkCreate = useBulkCreateHotelRooms();
  const [batches, setBatches] = useState<RoomBatchDraft[]>([{ count: "", capacity: "" }]);

  function updateBatch(index: number, field: keyof RoomBatchDraft, value: string) {
    setBatches((rows) => rows.map((r, i) => (i === index ? { ...r, [field]: value } : r)));
  }

  function addBatch() {
    setBatches((rows) => [...rows, { count: "", capacity: "" }]);
  }

  function removeBatch(index: number) {
    setBatches((rows) => rows.filter((_, i) => i !== index));
  }

  const payloadBatches = batches
    .map((b) => ({ count: Number(b.count), capacity: b.capacity.trim() ? Number(b.capacity) : undefined }))
    .filter((b) => b.count > 0);
  const totalRooms = payloadBatches.reduce((sum, b) => sum + b.count, 0);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (payloadBatches.length === 0) return;
    try {
      await bulkCreate.mutateAsync({ eventId, payload: { batches: payloadBatches } });
      toast("success", `${totalRooms} ${totalRooms === 1 ? "kamer" : "kamers"} aangemaakt.`);
      setBatches([{ count: "", capacity: "" }]);
      onClose();
    } catch {
      toast("error", "Kon kamers niet aanmaken.");
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      stacked
      guard
      title="Meerdere kamers"
      subtitle="Maak er in één keer een stel aan"
      footer={
        <Button type="submit" form="bulk-room-form" loading={bulkCreate.isPending} className="w-full" disabled={totalRooms === 0}>
          <BedDouble size={16} />
          {totalRooms === 0 ? "Vul minstens één groep in" : `${totalRooms} ${totalRooms === 1 ? "kamer" : "kamers"} aanmaken`}
        </Button>
      }
    >
      <form id="bulk-room-form" onSubmit={handleSubmit}>
        <SheetSection className="space-y-4">
        <p className="text-sm text-ink-3">
          Bijv. 10 kamers voor 2 personen, 2 kamers voor 3 personen. Kamernummers vul je later in, als je inchecked.
        </p>
        <div className="space-y-2.5">
          {batches.map((batch, i) => (
            <div key={i} className="flex items-end gap-2">
              <div className="flex-1">
                <label className="field-label">
                  Aantal kamers
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  className="input-field"
                  placeholder="10"
                  value={batch.count}
                  onChange={(e) => updateBatch(i, "count", e.target.value)}
                />
              </div>
              <div className="flex-1">
                <label className="field-label">
                  Personen per kamer
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  className="input-field"
                  placeholder="2"
                  value={batch.capacity}
                  onChange={(e) => updateBatch(i, "capacity", e.target.value)}
                />
              </div>
              {batches.length > 1 && (
                <button type="button" onClick={() => removeBatch(i)} aria-label={`Groep ${i + 1} verwijderen`} className="icon-btn mb-0.5">
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
        </div>

        <button
          type="button"
          onClick={addBatch}
          className="hit-area flex items-center gap-1.5 text-[12.5px] font-semibold text-brand-text hover:underline"
        >
          <Plus size={14} />
          Nog een groep
        </button>
        </SheetSection>
      </form>
    </TripSheet>
  );
}

// ── Room card ──────────────────────────────────────────────────────────────────

interface RoomCardProps {
  room: HotelRoom;
  eventId: string;
  users: NonNullable<ReturnType<typeof useUsers>["data"]>;
  currentUserName: string | undefined;
  /** Every name the signed-in member can be on this room under (`useMyNames`). */
  myNames: string[];
  /** People who are in more than one room (rooms made before the rule): their name gets a mark. */
  duplicates: RoomDuplicate[];
  /** Whether the member may change anything (not a read-only member): the pen and the sign-up buttons. */
  canEdit: boolean;
  /** You already sleep in a room: choosing another one moves you. */
  haveRoom: boolean;
  /** Only an admin deletes a room. */
  isAdmin: boolean;
  onEdit: (room: HotelRoom) => void;
  onDelete: (room: HotelRoom) => void;
}

// forwardRef: the grid's <AnimatePresence mode="popLayout"> measures each card
// through a ref to animate it out when a room is removed.
const RoomCard = forwardRef<HTMLDivElement, RoomCardProps>(function RoomCard({
  room,
  eventId,
  users,
  currentUserName,
  myNames,
  duplicates,
  canEdit,
  haveRoom,
  isAdmin,
  onEdit,
  onDelete,
}, ref) {
  const [expanded, setExpanded] = useState(false);
  const assignRoom = useAssignHotelRoom();
  const leaveRoom = useLeaveHotelRoom();

  // On the room under the current name or under a former one (a rename, a Discord username).
  const myStoredNames = room.occupants.filter((o) => myNames.includes(o));
  const isMine = myStoredNames.length > 0;
  // People, not stored names: someone on the room under two names is one bed.
  const people = groupPeople(room.occupants, users ?? []);
  const isFull = room.capacity != null && people.length >= room.capacity;

  async function handleSelfAssign() {
    if (!currentUserName) return;
    try {
      // A person sleeps in one room: the backend moves me out of my other room and says so.
      const { moved } = await assignRoom.mutateAsync({ eventId, roomId: room.id, userNames: [currentUserName], alsoNames: myNames });
      const movedText = roomMoveMessage(moved, room.room_number);
      toast(movedText ? "info" : "success", movedText || "Je slaapt in deze kamer.");
    } catch (err) {
      toast("error", err instanceof ApiError && err.status === 400 ? err.message : "Kon je niet aanmelden voor deze kamer. Mogelijk zit hij al vol.");
    }
  }

  async function handleSelfLeave() {
    if (myStoredNames.length === 0) return;
    const sure = await askConfirm({ title: "Kamer verlaten?", message: "Je staat daarna niet meer op deze kamer.", confirmLabel: "Kamer verlaten", cancelLabel: "Annuleren" });
    if (!sure) return;
    try {
      for (const userName of myStoredNames) await leaveRoom.mutateAsync({ eventId, roomId: room.id, userName });
    } catch {
      toast("error", "Kon je niet afmelden van deze kamer.");
    }
  }

  const isPending = assignRoom.isPending || leaveRoom.isPending;

  return (
    <motion.div
      ref={ref}
      layout
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className={`flex min-w-0 flex-col gap-3 rounded-2xl bg-surface p-4 border-1.5 ${isMine ? "border-brand-text" : "border-line"}`}
    >
      {/* Header row: the room number, big; a room without one goes by its name or by who is in it */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`block break-words font-display font-extrabold uppercase leading-[0.95] text-ink ${room.room_number ? "text-[34px]" : "text-[22px]"}`}
          >
            {roomHeading(room)}
          </span>
          {room.room_number && room.name && <span className="mt-1 block break-words text-[13px] font-semibold text-ink-2">{room.name}</span>}
          {!room.room_number && <span className="mt-1 block text-[12px] text-ink-3">Nog geen nummer</span>}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
            {/* A bare number is the floor; say so, a boxed "2" next to "2 van 4 bezet" read as a count. */}
            {room.floor && <span className="tag">{/^\d+$/.test(room.floor.trim()) ? `Verdieping ${room.floor.trim()}` : room.floor}</span>}
            <span className="text-[12.5px] tabular-nums text-ink-3">
              {room.capacity != null
                ? `${people.length} van ${room.capacity} bezet`
                : people.length === 0
                  ? "Leeg"
                  : `${people.length} ${people.length === 1 ? "persoon" : "personen"}`}
            </span>
            {isMine && <span className="pill pill-neutral">Jij</span>}
          </div>
        </div>

        {/* Every member edits (and puts others in); only an admin deletes. */}
        {canEdit && (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onEdit(room)}
              className="icon-btn"
              title="Bewerken"
              aria-label={`${roomHeading(room)} bewerken`}
            >
              <Pencil size={16} />
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => onDelete(room)}
                className="icon-btn"
                title="Verwijderen"
                aria-label={`${roomHeading(room)} verwijderen`}
              >
                <Trash2 size={16} />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Occupants: names below the number */}
      {people.length > 0 && (
        <p className="break-words text-[13px] leading-snug text-ink-2">
          {people.map((person, i) => {
            const also = otherRoomsOf(person, room, duplicates);
            const alsoText = `Staat ook in ${joinNames(also.map(roomLabel))}`;
            return (
              <span key={person.name}>
                {i > 0 && ", "}
                <span className={person.names.some((n) => myNames.includes(n)) ? "font-semibold text-ink" : undefined}>{person.name}</span>
                {also.length > 0 && (
                  <span className="pill pill-warn ml-1.5 align-middle" title={alsoText} aria-label={`${person.name}: ${alsoText}`}>
                    {also.length === 1 && also[0].room_number ? `Ook in kamer ${also[0].room_number}` : also.length === 1 ? "Ook in een andere kamer" : `Ook in ${also.length} andere kamers`}
                  </span>
                )}
              </span>
            );
          })}
        </p>
      )}

      {/* Instructions */}
      {room.instructions && (
        <div className="rounded-lg bg-sunken px-3 py-2">
          <p className={`break-words text-xs leading-relaxed text-ink-2 ${!expanded ? "line-clamp-2" : ""}`}>
            {room.instructions}
          </p>
          {room.instructions.length > 80 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="mt-0.5 flex items-center gap-0.5 text-[12px] font-semibold text-brand-text hover:underline"
            >
              {expanded ? <><ChevronUp size={12} /> Minder</> : <><ChevronDown size={12} /> Meer</>}
            </button>
          )}
        </div>
      )}

      {/* Self-assign / leave: a full room has nothing to offer. */}
      {canEdit && currentUserName && (isMine || !isFull) && (
        <div className="mt-auto pt-1">
          {isMine ? (
            // Leaving is the exception, so it is a quiet link and not a button in the place of the main action.
            <button type="button" onClick={handleSelfLeave} disabled={isPending} className="hit-area text-[13px] font-semibold text-ink-2 hover:text-bad hover:underline">
              {isPending ? "Bezig…" : "Haal mij uit deze kamer"}
            </button>
          ) : (
            <button type="button" onClick={handleSelfAssign} disabled={isPending} className="btn-primary w-full">
              {isPending ? "Bezig…" : haveRoom ? "Verhuis mij hierheen" : "Ik slaap hier"}
            </button>
          )}
        </div>
      )}
    </motion.div>
  );
});

// ── Page ───────────────────────────────────────────────────────────────────────

const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } },
};

/**
 * Event › Hotel (the address, stay and rooms), opened as a bottom sheet over Overzicht. Rooms belong to
 * the whole trip — the backend keys them by the trip's multi-day group — so
 * any hotel day's id reaches the same set.
 */
export function TripRoomsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { trip } = useTrip();
  const event = trip.days.find((d) => d.ev.is_hotel)?.ev;
  const id = event?.id;

  const { data: rooms = [], isLoading } = useHotelRooms(id ?? "", { enabled: !!id });
  const { data: users = [] } = useUsers();
  const { data: currentUser } = useCurrentUser();

  const isAdmin = currentUser?.is_admin ?? false;
  const canEdit = !useIsViewer();
  const currentUserName = currentUser?.name;
  const { myNames } = useMyNames();

  const deleteRoom = useAdminDeleteHotelRoom();

  const [modalRoom, setModalRoom] = useState<HotelRoom | null | "new">(null);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [unassignedOpen, setUnassignedOpen] = useState(false);

  const userNames = users.map((u) => u.name);

  // Stats
  const summary = tripRoomSummary(trip, rooms, users);
  const unassigned = tripRoomGaps(trip, rooms, users);
  const duplicates = peopleInSeveralRooms(rooms, users);
  // For who can sort it out: an admin, or the person themselves. Others see it at the name, in the room.
  const showDuplicates = isAdmin || duplicates.some((d) => myNames.some((n) => d.person.identities.has(n.toLowerCase())));
  const info = tripInfo(trip);

  if (!event) {
    return (
      <TripSheet open={open} onClose={onClose} title="Hotel">
        <EmptyState icon={<BedDouble size={22} />} title="Dit evenement heeft geen hotel" />
      </TripSheet>
    );
  }

  async function handleDelete(room: HotelRoom) {
    if (confirmDeleteId !== room.id) {
      setConfirmDeleteId(room.id);
      return;
    }
    try {
      await deleteRoom.mutateAsync({ eventId: id!, roomId: room.id });
      toast("success", `${roomHeading(room)} verwijderd.`);
      setConfirmDeleteId(null);
    } catch {
      toast("error", "Kon kamer niet verwijderen.");
    }
  }

  // Delete confirmation replaces the sheet's footer instead of floating a
  // separate fixed banner — a fixed-position element would sit relative to
  // the sheet's own animated panel, not the viewport.
  const deleteConfirmFooter = confirmDeleteId ? (
    <div className="flex items-center gap-3">
      <AlertCircle size={16} className="shrink-0 text-bad" />
      <p className="flex-1 text-sm font-semibold text-ink">Kamer verwijderen?</p>
      <Button size="sm" variant="secondary" onClick={() => setConfirmDeleteId(null)}>
        Annuleren
      </Button>
      <Button
        size="sm"
        variant="danger"
        loading={deleteRoom.isPending}
        onClick={() => {
          const room = rooms.find((r) => r.id === confirmDeleteId);
          if (room) handleDelete(room);
        }}
      >
        Verwijderen
      </Button>
    </div>
  ) : !canEdit ? undefined : (
    <div className={`grid gap-2 ${isAdmin ? "grid-cols-2" : "grid-cols-1"}`}>
      {/* Many rooms at once is for whoever booked them. */}
      {isAdmin && (
        <button type="button" onClick={() => setBulkModalOpen(true)} className="btn-soft min-w-0 px-3">
          <Layers size={16} className="shrink-0" />
          Meerdere
        </button>
      )}
      <Button onClick={() => setModalRoom("new")} className="min-w-0 px-3">
        <Plus size={16} className="shrink-0" />
        Nieuwe kamer
      </Button>
    </div>
  );

  return (
    <TripSheet open={open} onClose={onClose} title="Hotel" subtitle={`${stayRange(trip)} · ${trip.title}`} footer={deleteConfirmFooter}>

      <div className="space-y-5">

        <HotelAddress event={info} />
        <HotelBooking event={info} />
        <HotelNotes event={info} />

        {/* The numbers first: how many rooms, how many people are in one. */}
        <p className="section-label">
          {summary.rooms} {summary.rooms === 1 ? "kamer" : "kamers"} · {summary.seats !== null && `${summary.seats} ${summary.seats === 1 ? "plaats" : "plaatsen"} · `}{summary.assigned} van {summary.people} {summary.assigned === 1 ? "heeft" : "hebben"} een kamer
        </p>

        {/* Rooms made before "a person sleeps in one room" can still hold somebody twice: say so, they fix it by picking a room again. */}
        {duplicates.length > 0 && showDuplicates && (
          <div className="notice-warn flex items-start gap-3 px-4 py-3.5" role="status">
            <AlertCircle size={16} className="mt-0.5 shrink-0 text-warn" />
            <div className="min-w-0 flex-1">
              <p className="break-words text-sm font-semibold leading-tight text-warn">{duplicateNotice(duplicates)}</p>
              <p className="mt-1 text-[12.5px] leading-snug text-ink-2">
                Tik bij de juiste kamer op het potlood en kies {duplicates.length === 1 ? "die persoon" : "ze"} daar opnieuw: dan
                {duplicates.length === 1 ? " verdwijnt die" : " verdwijnen ze"} uit de andere kamers.
              </p>
            </div>
          </div>
        )}

        {/* ── Room grid ─────────────────────────────────────────────── */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="card-surface animate-pulse p-4">
                <div className="mb-2 h-8 w-16 rounded-md bg-sunken" />
                <div className="mb-4 h-3 w-24 rounded-md bg-sunken" />
                <div className="h-3 w-40 rounded-md bg-sunken" />
              </div>
            ))}
          </div>
        ) : rooms.length === 0 ? (
          <EmptyState
            compact
            icon={<BedDouble size={22} />}
            title="Nog geen kamers aangemaakt"
            description="Maak de eerste kamer aan en wijs leden toe."
          />
        ) : (
          <motion.div
            className="grid grid-cols-1 items-stretch gap-3 sm:grid-cols-2"
            variants={container}
            initial="hidden"
            animate="show"
          >
            <AnimatePresence mode="popLayout">
              {/* Your own room first. */}
              {[...rooms].sort((a, b) => Number(b.occupants.some((o) => myNames.includes(o))) - Number(a.occupants.some((o) => myNames.includes(o)))).map((room) => (
                <RoomCard
                  key={room.id}
                  room={room}
                  eventId={id!}
                  users={users}
                  currentUserName={currentUserName}
                  myNames={myNames}
                  duplicates={duplicates}
                  canEdit={canEdit}
                  haveRoom={rooms.some((r) => r.occupants.some((n) => myNames.includes(n)))}
                  isAdmin={isAdmin}
                  onEdit={(r) => setModalRoom(r)}
                  onDelete={handleDelete}
                />
              ))}
            </AnimatePresence>
          </motion.div>
        )}

        {/* ── Unassigned strip ──────────────────────────────────────── */}
        {unassigned.length > 0 && (
          <div className="notice-warn">
            <button
              type="button"
              onClick={() => setUnassignedOpen((v) => !v)}
              aria-expanded={unassignedOpen}
              className="flex w-full items-start gap-3 px-4 py-3.5 text-left"
            >
              <AlertCircle size={16} className="mt-0.5 shrink-0 text-warn" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold leading-tight text-warn">
                  {unassigned.length} {unassigned.length === 1 ? "persoon heeft" : "mensen hebben"} nog geen kamer
                </p>
                {!unassignedOpen && (
                  <div className="mt-1.5">
                    <AvatarStack names={unassigned} size="sm" max={10} ringClass="!border-warn-soft" />
                  </div>
                )}
              </div>
              <ChevronDown
                size={16}
                className={`mt-0.5 shrink-0 text-warn transition-transform ${unassignedOpen ? "rotate-180" : ""}`}
              />
            </button>
            {unassignedOpen && (
              <ul className="space-y-2 border-t border-warn-line px-4 py-3">
                {unassigned.map((name) => {
                  const u = users.find((x) => x.name === name || x.discord_username === name || x.aliases?.includes(name));
                  return (
                    <li key={name} className="flex items-center gap-2.5">
                      <UserAvatar name={u?.name ?? name} user={u} className="h-6 w-6 shrink-0 text-[8px] !border-0" />
                      <span className="truncate text-sm font-medium text-ink">{u?.name ?? name}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}

      </div>

      {/* ── Create / Edit modal ─────────────────────────────────────── */}
      <RoomModal
        key={modalRoom === "new" ? "new" : (modalRoom !== null ? modalRoom.id : "closed")}
        open={modalRoom !== null}
        onClose={() => setModalRoom(null)}
        room={modalRoom === "new" ? null : (modalRoom ?? null)}
        eventId={id!}
        userNames={userNames}
        rooms={rooms}
        users={users}
      />

      {/* ── Bulk create modal ────────────────────────────────────────── */}
      <BulkRoomModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        eventId={id!}
      />
    </TripSheet>
  );
}
