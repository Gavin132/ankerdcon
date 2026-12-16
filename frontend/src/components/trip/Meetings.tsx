import { useState } from "react";
import { Check, ChevronRight, Plus, Trash2, Users } from "lucide-react";
import { Button } from "../common/Button";
import { TripSheet } from "./TripSheet";
import { SheetSection } from "./SheetSection";
import { OptionalMark } from "../common/OptionalMark";
import { useMeetingActions, useMeetings } from "../../hooks/useMeetings";
import { useCurrentUser, useMyNames } from "../../hooks/useUsers";
import { useIsViewer } from "../../hooks/useIsViewer";
import { askConfirm } from "../../store/confirm.store";
import { toast } from "../../store/toast.store";
import { getNow } from "../../store/time.store";
import { toDateKey, toDateTimeLocal } from "../../utils/date";
import { isOwnName } from "../../utils/people";
import { visibleMeetings } from "../../utils/meetings";
import type { Trip } from "../../utils/trips";
import type { Meeting, MeetingAnswer } from "../../types";

const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** The meeting points of today, inside the "Vandaag" block: where, when, who is coming, and setting a new one. */
export function Meetings({ trip }: { trip: Trip }) {
  const { data = [] } = useMeetings(trip.id);
  const viewer = useIsViewer();
  const [adding, setAdding] = useState(false);
  const meetings = visibleMeetings(data, getNow());
  const today = toDateKey(getNow());
  const dayId = (trip.days.find((d) => toDateKey(d.date) === today) ?? trip.days[0]).ev.id;

  if (viewer && meetings.length === 0) return null;

  return (
    <>
      <div className="card-surface divide-y divide-line overflow-hidden">
        {meetings.map((m) => <MeetingRow key={m.id} trip={trip} meeting={m} />)}
        {/* With a meeting point already set, a second one is rare: a quiet line instead of a full row. */}
        {!viewer && meetings.length === 0 && (
          <button type="button" onClick={() => setAdding(true)} className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-sunken">
            <span className="flex w-14 shrink-0 justify-center text-ink"><Users size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold text-ink">Verzamelpunt afspreken</span>
              <span className="block truncate text-[12px] text-ink-3">Waar en hoe laat komen we samen?</span>
            </span>
            <ChevronRight size={16} className="shrink-0 text-ink-3" />
          </button>
        )}
        {!viewer && meetings.length > 0 && (
          <button type="button" onClick={() => setAdding(true)} className="flex min-h-11 w-full items-center gap-1.5 px-3 py-2 pl-[68px] text-left text-[13px] font-semibold text-brand-text hover:bg-sunken">
            <Plus size={14} /> Nog een verzamelpunt
          </button>
        )}
      </div>
      <NewMeetingSheet trip={trip} dayId={dayId} open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

function MeetingRow({ trip, meeting }: { trip: Trip; meeting: Meeting }) {
  const { myNames } = useMyNames();
  const { data: me } = useCurrentUser();
  const viewer = useIsViewer();
  const { answer, remove } = useMeetingActions(trip.id);
  const mine = meeting.answers.find((a) => isOwnName(myNames, a.user_name))?.answer ?? null;
  const who = (value: MeetingAnswer["answer"]) => meeting.answers.filter((a) => a.answer === value).map((a) => a.user_name);
  const coming = who("coming");
  const late = who("late");
  const canRemove = !viewer && (isOwnName(myNames, meeting.created_by) || !!me?.is_admin);

  async function pick(value: MeetingAnswer["answer"]) {
    try {
      await answer.mutateAsync({ id: meeting.id, answer: mine === value ? null : value });
    } catch (e) {
      toast("error", errorText(e, "Je antwoord is niet opgeslagen. Probeer opnieuw."));
    }
  }

  async function onRemove() {
    const sure = await askConfirm({ title: "Verzamelpunt verwijderen?", message: "Niemand ziet het daarna nog.", confirmLabel: "Verwijderen", cancelLabel: "Annuleren" });
    if (!sure) return;
    try {
      await remove.mutateAsync(meeting.id);
    } catch (e) {
      toast("error", errorText(e, "Kon het verzamelpunt niet verwijderen. Probeer opnieuw."));
    }
  }

  return (
    <div className="px-3 py-3">
      <div className="flex items-start gap-3">
        <span className="flex w-14 shrink-0 justify-center font-display text-[20px] font-extrabold leading-none tabular-nums text-ink">
          {meeting.meet_at.slice(11, 16)}
        </span>
        <div className="min-w-0 flex-1">
          {/* One line for what and where, one for who: "Groepsfoto · bij de vlaggen", "Sam komt · Noor later". */}
          <p className="break-words text-[14px] font-semibold text-ink">
            {meeting.purpose ? `${meeting.purpose} · ${meeting.place}` : `Verzamelen: ${meeting.place}`}
          </p>
          {(coming.length > 0 || late.length > 0) && (
            <p className="break-words text-[12.5px] text-ink-2">
              {[
                coming.length > 0 && `${coming.join(", ")} ${coming.length === 1 ? "komt" : "komen"}`,
                late.length > 0 && `${late.join(", ")} later`,
              ].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
        {canRemove && (
          <button type="button" onClick={onRemove} aria-label={`Verzamelpunt ${meeting.place} verwijderen`} className="icon-btn hover:text-bad">
            <Trash2 size={16} />
          </button>
        )}
      </div>
      {!viewer && (
        <div className="mt-2 flex flex-wrap gap-1.5 pl-[68px]">
          {([["coming", "Ik kom"], ["late", "Ik ben later"]] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => pick(value)}
              disabled={answer.isPending}
              aria-pressed={mine === value}
              className={`chip ${mine === value ? "chip-on" : "chip-off"}`}
            >
              {mine === value && <Check size={12} aria-hidden />}
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function NewMeetingSheet({ trip, dayId, open, onClose }: { trip: Trip; dayId: string; open: boolean; onClose: () => void }) {
  const { create } = useMeetingActions(trip.id);
  const [time, setTime] = useState("");
  const [place, setPlace] = useState("");
  const [purpose, setPurpose] = useState("");
  const [tried, setTried] = useState(false);

  function close() {
    setTime("");
    setPlace("");
    setPurpose("");
    setTried(false);
    onClose();
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (!time || !place.trim()) return;
    try {
      await create.mutateAsync({ day_id: dayId, meet_at: `${toDateTimeLocal(getNow()).slice(0, 10)}T${time}`, place: place.trim(), purpose: purpose.trim() || undefined });
      toast("success", "Verzamelpunt gedeeld.");
      close();
    } catch (err) {
      toast("error", errorText(err, "Kon het verzamelpunt niet opslaan. Probeer opnieuw."));
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={close}
      title="Verzamelpunt"
      subtitle="Wie vandaag meegaat krijgt een melding"
      footer={<Button type="submit" form="meeting-form" loading={create.isPending} className="w-full">Delen</Button>}
    >
      <form id="meeting-form" onSubmit={submit} noValidate>
        <SheetSection className="space-y-4">
          <div>
            <label className="field-label" htmlFor="meeting-place">Waar?</label>
            <input
              id="meeting-place"
              className={`input-field ${tried && !place.trim() ? "input-invalid" : ""}`}
              placeholder="Bijv. bij de hoofdingang"
              maxLength={120}
              value={place}
              onChange={(e) => setPlace(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="meeting-time">Hoe laat?</label>
            <input
              id="meeting-time"
              type="time"
              className={`input-field ${tried && !time ? "input-invalid" : ""}`}
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="meeting-purpose">Waarvoor? <OptionalMark /></label>
            <input
              id="meeting-purpose"
              className="input-field"
              placeholder="Bijv. groepsfoto"
              maxLength={80}
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
            />
          </div>
        </SheetSection>
      </form>
    </TripSheet>
  );
}
