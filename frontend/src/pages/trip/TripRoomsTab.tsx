import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { BedDouble, X } from "lucide-react";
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
import { EmptyState } from "../../components/common/EmptyState";
import { NamePicker } from "../../components/common/NamePicker";
import { TripSheet } from "../../components/trip/TripSheet";
import { ClosedRow } from "../../components/trip/ClosedRow";
import { SheetDanger } from "../../components/trip/SheetDanger";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { Collapse } from "../../components/common/Collapse";
import { Button } from "../../components/common/Button";
import { toast, toastUndo } from "../../store/toast.store";
import { askConfirm } from "../../store/confirm.store";
import { isTripOver, stayRange } from "../../utils/trips";
import { bedsLine, tripInfo, tripRoomGaps } from "../../utils/trips";
import { findUser, groupPeople } from "../../utils/people";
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
  roomsInOrder,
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
  onMany,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  room: HotelRoom | null; // null = create mode
  eventId: string;
  userNames: string[];
  /** Every room of the hotel and every member: who is picked and already sleeps elsewhere is moved, and the form says so. */
  rooms: HotelRoom[];
  users: User[];
  /** Only for an admin: many rooms at once, and deleting one. */
  onMany?: () => void;
  onDelete?: (room: HotelRoom) => void;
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
    // Under the name people have now, as in the list; the room may still hold an older one.
    occupants: groupPeople(room?.occupants ?? [], users).map((p) => p.name),
  });

  // Back to the name the room already holds, so nobody who stays counts as new.
  const storedNames = new Map(groupPeople(room?.occupants ?? [], users).map((p) => [p.name, p.names]));
  const toSave = () => ({ ...values, occupants: values.occupants.flatMap((n) => storedNames.get(n) ?? [n]) });

  const [row, setRow] = useState<string | null>(null);
  const toggleRow = (key: string) => setRow((now) => (now === key ? null : key));
  const isPending = createRoom.isPending || updateRoom.isPending;
  // A person sleeps in one room: whoever is picked and sleeps in another room now is moved here.
  const movingHere = moveHint(peopleInOtherRooms(values.occupants, rooms, users, room?.id ?? null));

  /** In the list of names, so you see who still needs a bed before you pick. */
  const sleepsIn = (name: string) => {
    const at = peopleInOtherRooms([name], rooms, users, room?.id ?? null)[0]?.rooms;
    return at ? `Slaapt in ${joinNames(at.map(roomLabel))}` : undefined;
  };

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const number = values.room_number.trim();
    const name = values.name.trim() || (number ? `Kamer ${number}` : "Kamer");
    try {
      let moved;
      if (isEdit) {
        ({ moved } = await updateRoom.mutateAsync({ eventId, roomId: room.id, payload: roomEditPayload(toSave(), !!room.name) }));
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
      toast("error", errorText(err, "Kon kamer niet opslaan."));
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      stacked
      guard
      title={isEdit ? "Kamer wijzigen" : "Nieuwe kamer"}
      subtitle={isEdit ? (room.room_number ? `Kamer ${room.room_number}` : roomHeading(room)) : undefined}
      footer={<Button type="submit" form="room-form" loading={isPending} className="w-full">{isEdit ? "Opslaan" : "Kamer aanmaken"}</Button>}
    >
      <form id="room-form" onSubmit={handleSubmit}>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="field-label" htmlFor="room-number">Kamernummer</label>
              <input id="room-number" className="input-field" maxLength={30} value={values.room_number} onChange={(e) => setValues((v) => ({ ...v, room_number: e.target.value }))} />
            </div>
            <div>
              <label className="field-label" htmlFor="room-beds">Slaapplaatsen</label>
              <input id="room-beds" type="number" inputMode="numeric" min={1} className="input-field" value={values.capacity} onChange={(e) => setValues((v) => ({ ...v, capacity: e.target.value }))} />
            </div>
          </div>
          <div>
            <p className="field-label">Wie slapen er</p>
            <NamePicker
              multiple
              options={userNames}
              value={values.occupants}
              note={(name) => sleepsIn(name)}
              onChange={(names) => setValues((v) => ({ ...v, occupants: names }))}
              color="sky"
            />
            {movingHere && <p className="mt-1.5 text-[13px] leading-snug text-ink-2">{movingHere}</p>}
          </div>
        </div>

        <SheetRows className="mt-5" label="Meer over de kamer">
          <ClosedRow label="Naam" answer={values.name} open={row === "name"} onToggle={() => toggleRow("name")}>
            <input className="input-field" placeholder="Bijv. de knuffelkamer" aria-label="Naam van de kamer" maxLength={40} value={values.name} onChange={(e) => setValues((v) => ({ ...v, name: e.target.value }))} />
          </ClosedRow>
          <ClosedRow label="Verdieping" answer={values.floor} open={row === "floor"} onToggle={() => toggleRow("floor")}>
            <input className="input-field" aria-label="Verdieping" maxLength={30} value={values.floor} onChange={(e) => setValues((v) => ({ ...v, floor: e.target.value }))} />
          </ClosedRow>
          <ClosedRow label="Hoe kom je er" answer={values.instructions} open={row === "route"} onToggle={() => toggleRow("route")}>
            <textarea className="input-field resize-none" aria-label="Hoe kom je er" rows={3} placeholder="Bijv. lift A naar verdieping 3, dan links de gang in" maxLength={1000} value={values.instructions} onChange={(e) => setValues((v) => ({ ...v, instructions: e.target.value }))} />
          </ClosedRow>
          {!isEdit && onMany && <SheetRow title="Meerdere kamers tegelijk" onClick={onMany} />}
        </SheetRows>
      </form>
      {isEdit && onDelete && (
        <div className="mt-8">
          <SheetDanger label="Kamer verwijderen" title={`${roomHeading(room)} verwijderen?`} message={room.occupants.length > 0 ? "Wie er slaapt, heeft daarna geen kamer meer." : "De kamer verdwijnt voor iedereen."} onConfirm={() => onDelete(room)} />
        </div>
      )}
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
    if (payloadBatches.length === 0) {
      toast("error", "Vul in hoeveel kamers je wilt.");
      return;
    }
    try {
      await bulkCreate.mutateAsync({ eventId, payload: { batches: payloadBatches } });
      toast("success", `${totalRooms} ${totalRooms === 1 ? "kamer" : "kamers"} aangemaakt.`);
      setBatches([{ count: "", capacity: "" }]);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon kamers niet aanmaken."));
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      stacked
      guard
      title="Meerdere kamers"
      footer={
        <Button type="submit" form="bulk-room-form" loading={bulkCreate.isPending} className="w-full">
          {totalRooms === 0 ? "Kamers aanmaken" : `${totalRooms} ${totalRooms === 1 ? "kamer" : "kamers"} aanmaken`}
        </Button>
      }
    >
      <form id="bulk-room-form" onSubmit={handleSubmit}>
        <div className="space-y-4">
        <p className="text-[13px] text-ink-2">Kamernummers vul je later in, bij het inchecken.</p>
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
          className="btn-soft w-full"
        >
          Andere kamergrootte erbij
        </button>
        </div>
      </form>
    </TripSheet>
  );
}

// ── One room ───────────────────────────────────────────────────────────────────

interface RoomRowProps {
  room: HotelRoom;
  eventId: string;
  users: User[];
  currentUserName: string | undefined;
  /** Every name the signed-in member can be on this room under (`useMyNames`). */
  myNames: string[];
  /** People who are in more than one room (rooms made before the rule): it says so under the names. */
  duplicates: RoomDuplicate[];
  /** Whether the member may change anything (not a read-only member). */
  canEdit: boolean;
  /** You already sleep in a room: choosing another one moves you. */
  myRoom: HotelRoom | undefined;
  /** Some room has a number: then every row keeps the space for one. */
  numbered: boolean;
  onEdit: (room: HotelRoom) => void;
}

/** A room: its number, who sleeps there and whether there is a bed left. The rest is one tap away. */
function RoomRow({ room, eventId, users, currentUserName, myNames, duplicates, canEdit, myRoom, numbered, onEdit }: RoomRowProps) {
  const [open, setOpen] = useState(false);
  const haveRoom = !!myRoom;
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
      toastUndo(movedText || "Je slaapt in deze kamer.", () => {
        const back = myRoom
          ? assignRoom.mutateAsync({ eventId, roomId: myRoom.id, userNames: [currentUserName], alsoNames: myNames })
          : leaveRoom.mutateAsync({ eventId, roomId: room.id, userName: currentUserName });
        back.catch((e: unknown) => toast("error", errorText(e, "Terugzetten lukte niet. Kijk of je bed er nog is.")));
      });
    } catch (err) {
      toast("error", errorText(err, "Kon je niet aanmelden voor deze kamer. Mogelijk zit hij al vol."));
    }
  }

  async function handleSelfLeave() {
    if (myStoredNames.length === 0) return;
    const sure = await askConfirm({ title: "Kamer verlaten?", message: "Je staat daarna niet meer op deze kamer.", confirmLabel: "Kamer verlaten", cancelLabel: "Annuleren" });
    if (!sure) return;
    try {
      for (const userName of myStoredNames) await leaveRoom.mutateAsync({ eventId, roomId: room.id, userName });
    } catch (e) {
      toast("error", errorText(e, "Kon je niet afmelden van deze kamer."));
    }
  }

  const isPending = assignRoom.isPending || leaveRoom.isPending;

  const isMe = (names: string[]) => names.some((n) => myNames.includes(n));
  const names = [...people].sort((a, b) => Number(isMe(b.names)) - Number(isMe(a.names))).map((p) => (isMe(p.names) ? "Jij" : p.name));
  const twice = people.flatMap((person) => {
    const also = otherRoomsOf(person, room, duplicates);
    return also.length > 0 ? [`${person.name} staat ook in ${joinNames(also.map(roomLabel))}`] : [];
  });
  // A bare number is the floor; say so.
  const floor = room.floor && (/^\d+$/.test(room.floor.trim()) ? `Verdieping ${room.floor.trim()}` : room.floor);
  const canPick = canEdit && !!currentUserName && !isMine && !isFull;

  return (
    <SheetRow
      mine={isMine}
      expanded={open}
      onClick={() => setOpen((v) => !v)}
      lead={numbered && <span className="min-w-[50px] max-w-[96px] shrink-0 break-words font-display text-[23px] font-extrabold uppercase leading-none text-ink">{room.room_number || "–"}</span>}
      title={names.length > 0 ? joinNames(names) : "Leeg"}
      sub={
        <>
          {[room.name, floor, !room.room_number && "Nog geen nummer"].filter(Boolean).join(" · ")}
          {twice.map((t) => <span key={t} className="block font-semibold text-warn">{t}</span>)}
        </>
      }
      right={room.capacity == null ? undefined : isFull ? "vol" : `${room.capacity - people.length} vrij`}
      // The first room is one tap; moving to another one is inside the row, so nobody moves by accident.
      action={canPick && !haveRoom && !open ? <Button size="sm" loading={isPending} onClick={handleSelfAssign}>Ik slaap hier</Button> : undefined}
    >
      <Collapse open={open}>
        <div className="space-y-3 bg-surface px-5 pb-5 pt-3">
          {room.instructions && <p className="whitespace-pre-wrap break-words text-[15px] text-ink">{room.instructions}</p>}
          {canPick && <Button className="w-full" loading={isPending} onClick={handleSelfAssign}>{haveRoom ? "Verhuis mij hierheen" : "Ik slaap hier"}</Button>}
          {canEdit && <button type="button" onClick={() => onEdit(room)} className="btn-soft w-full">Kamer wijzigen</button>}
          {canEdit && isMine && (
            <button type="button" onClick={handleSelfLeave} disabled={isPending} className="flex min-h-11 items-center text-[15px] font-semibold text-bad hover:underline">Haal mij uit deze kamer</button>
          )}
          {!canEdit && !room.instructions && <p className="text-[13px] text-ink-2">Meer is er nog niet ingevuld.</p>}
        </div>
      </Collapse>
    </SheetRow>
  );
}

// ── Page ───────────────────────────────────────────────────────────────────────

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
  /** The fact about the hotel that is open. */
  const [fact, setFact] = useState<string | null>(null);

  const userNames = users.map((u) => u.name);

  const beds = isTripOver(trip) ? null : bedsLine(trip, rooms, users);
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
    try {
      await deleteRoom.mutateAsync({ eventId: id!, roomId: room.id });
      toast("success", `${roomHeading(room)} verwijderd.`);
      setModalRoom(null);
    } catch (e) {
      toast("error", errorText(e, "Kon kamer niet verwijderen."));
    }
  }

  const isMine = (r: HotelRoom) => r.occupants.some((n) => myNames.includes(n));
  const myRoom = rooms.find(isMine);
  const numbered = rooms.some((r) => !!r.room_number);
  const address = info.hotel_location || info.location;
  const toggleFact = (key: string) => setFact(fact === key ? null : key);

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      title="Hotel"
      subtitle={stayRange(trip)}
      footer={canEdit && (isAdmin || !isTripOver(trip)) ? <button type="button" onClick={() => setModalRoom("new")} className="btn-soft w-full">Nieuwe kamer</button> : undefined}
    >
      <div className="space-y-8">
        {(address || info.hotel_booking_name || info.hotel_info) && (
          <section aria-label="Het hotel">
            <h3 className="section-label mb-2">Het hotel</h3>
            <SheetRows label="Het hotel">
              {address && (
                <SheetRow title="Adres" sub={address.split(",")[0]} expanded={fact === "address"} onClick={() => toggleFact("address")}>
                  {fact === "address" && <a href={`https://maps.google.com/?q=${encodeURIComponent(address)}`} target="_blank" rel="noopener noreferrer" className="block break-words px-5 pb-4 text-[15px] text-brand-text hover:underline">{address}</a>}
                </SheetRow>
              )}
              {info.hotel_booking_name && <SheetRow title="Geboekt op naam van" sub={info.hotel_booking_name} />}
              {info.hotel_info && (
                <SheetRow title="Goed om te weten" sub={fact === "info" ? undefined : <span className="line-clamp-1">{info.hotel_info}</span>} expanded={fact === "info"} onClick={() => toggleFact("info")}>
                  {fact === "info" && <p className="whitespace-pre-wrap break-words px-5 pb-4 text-[15px] text-ink">{info.hotel_info}</p>}
                </SheetRow>
              )}
            </SheetRows>
          </section>
        )}

        <section aria-label="Kamers">
          <h3 className={`section-label ${beds ? "" : "mb-2"}`}>Kamers</h3>
          {beds && (
            <p className="mb-2 text-[13px] text-ink-2">
              {beds.text}{beds.short > 0 && <b className="font-semibold text-warn"> · {beds.short} te weinig</b>}
            </p>
          )}
          {/* Rooms made before "a person sleeps in one room" can still hold somebody twice: they fix it by picking a room again. */}
          {duplicates.length > 0 && showDuplicates && (
            <div className="notice-warn mb-2 px-4 py-3" role="status">
              <p className="break-words text-[15px] font-semibold leading-snug text-warn">{duplicateNotice(duplicates)}</p>
              <p className="mt-1 text-[13px] leading-snug text-ink-2">Open de juiste kamer, tik op &quot;Kamer wijzigen&quot; en kies {duplicates.length === 1 ? "die persoon" : "ze"} daar opnieuw.</p>
            </div>
          )}
          {isLoading ? <div className="h-40 animate-pulse rounded-xl bg-sunken" /> : rooms.length === 0 ? (
            <EmptyState compact icon={<BedDouble size={22} />} title="Nog geen kamers" description={canEdit ? "Maak de eerste kamer aan." : undefined} />
          ) : (
            <SheetRows label="Kamers">
              {/* One list by number, so a room is where you look for it; "vol" or "2 vrij" is on the row. */}
              {roomsInOrder(rooms, isMine).map((room) => (
                <RoomRow
                  key={room.id}
                  room={room}
                  eventId={id!}
                  users={users}
                  currentUserName={currentUserName}
                  myNames={myNames}
                  duplicates={duplicates}
                  canEdit={canEdit}
                  myRoom={myRoom}
                  numbered={numbered}
                  onEdit={setModalRoom}
                />
              ))}
              {unassigned.length > 0 && (
                <SheetRow
                  // The space of a room number, so the words line up with the names above.
                  lead={numbered && <span aria-hidden className="min-w-[50px] shrink-0" />}
                  title="Nog geen kamer"
                  right={`${unassigned.length} ${unassigned.length === 1 ? "persoon" : "mensen"}`}
                  expanded={fact === "without"}
                  onClick={() => toggleFact("without")}
                >
                  {fact === "without" && <p className={`break-words pb-4 pr-5 text-[13px] leading-relaxed text-ink-2 ${numbered ? "pl-[82px]" : "pl-5"}`}>{joinNames(unassigned.map((n) => findUser(users, n)?.name ?? n))}</p>}
                </SheetRow>
              )}
            </SheetRows>
          )}
        </section>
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
        onMany={isAdmin ? () => { setModalRoom(null); setBulkModalOpen(true); } : undefined}
        onDelete={isAdmin ? (r) => void handleDelete(r) : undefined}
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
