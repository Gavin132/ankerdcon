import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { Button } from "../common/Button";
import { EmptyState } from "../common/EmptyState";
import { UserAvatar } from "../common/UserAvatar";
import { useMyNames } from "../../hooks/useUsers";
import { remindPeople } from "../../services/admin.service";
import { askConfirm } from "../../store/confirm.store";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { countOf } from "../../utils/format";
import { openPointsLine, OPEN_POINT_FILTERS, peopleMissing, type OpenPointsFilter, type OpenPointsRow } from "../../utils/openPoints";
import { isOwnName } from "../../utils/people";
import type { Trip } from "../../utils/trips";
import { SheetRows } from "./SheetRow";
import { TripSheet } from "./TripSheet";

interface Props {
  open: boolean;
  onClose: () => void;
  trip: Trip;
  rows: OpenPointsRow[];
  title?: string;
  /** Only what was chosen on the page behind it, without a choice of its own: then the sheet is the last step before sending. */
  only?: OpenPointsFilter;
  /** Opened from one person: only they are ticked. */
  onlyPerson?: string | null;
}

/**
 * For admins: everybody who still has something to arrange for this event, to remind them on Discord or to copy their
 * names. Everybody is ticked but yourself: you need no message from yourself.
 */
export function OpenPointsSheet({ open, onClose, trip, rows, title = "Wie moet nog wat", only, onlyPerson }: Props) {
  const { myNames } = useMyNames();
  const [chosen, setChosen] = useState<OpenPointsFilter>("all");
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  // Every opening starts again: what was ticked for one person says nothing about the next.
  useEffect(() => { if (open) setToggled({}); }, [open, onlyPerson]);
  const wanted = only ?? chosen;
  // Nobody misses it (any more): show everything instead of an empty list.
  const filter = peopleMissing(rows, wanted).length > 0 ? wanted : "all";
  const shown = useMemo(() => peopleMissing(rows, filter), [rows, filter]);
  const isPicked = (name: string) => toggled[name] ?? (onlyPerson ? name === onlyPerson : !isOwnName(myNames, name));
  const picked = shown.filter((r) => isPicked(r.person.name));

  const remind = useMutation({
    mutationFn: () => remindPeople(trip.id, picked.map((r) => ({ name: r.person.name, items: r.items }))),
    onSuccess: ({ sent, unreachable }) => {
      const who = `${sent} ${sent === 1 ? "persoon krijgt" : "mensen krijgen"} een bericht op Discord.`;
      toast(sent > 0 ? "success" : "error", unreachable.length > 0 ? `${who} Niet bereikt: ${unreachable.join(", ")}.` : who);
      if (sent > 0) onClose();
    },
    onError: (e) => toast("error", errorText(e, "Kon geen herinnering sturen. Probeer opnieuw.")),
  });

  async function send() {
    if (picked.length === 0) {
      toast("error", "Vink eerst aan wie een bericht krijgt.");
      return;
    }
    // Opened as a list to read, so ask first. Opened by "Herinneren", this sheet was the question.
    if (!only && !(await askConfirm({
      title: `${countOf(picked.length, "persoon", "mensen")} herinneren?`,
      message: "Een persoonlijk bericht op Discord, met wat er nog openstaat.",
      confirmLabel: "Versturen",
      cancelLabel: "Annuleren",
    }))) return;
    remind.mutate();
  }

  async function copyNames() {
    try {
      await navigator.clipboard.writeText(picked.map((r) => r.person.name).join(", "));
      toast("success", `${countOf(picked.length, "naam", "namen")} gekopieerd.`);
    } catch {
      toast("error", "Kon de namen niet kopiëren.");
    }
  }

  const footer = shown.length > 0 && (
    <div className="grid grid-cols-2 gap-2">
      <button type="button" disabled={picked.length === 0} onClick={() => void copyNames()} className="btn-soft !px-2">Kopieer namen</button>
      <Button className="!px-2" loading={remind.isPending} onClick={() => void send()}>{only ? "Versturen" : "Herinneren"} ({picked.length})</Button>
    </div>
  );

  return (
    <TripSheet open={open} onClose={onClose} title={title} subtitle={only ? "Een persoonlijk bericht op Discord" : trip.title} footer={footer}>
      {rows.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={22} />} title="Iedereen is klaar" description="Niemand mist nog een ticket, rit of kamer, en alles is betaald." />
      ) : (
        <>
          {!only && (
            <div role="group" aria-label="Wat ontbreekt" className="mb-3 flex flex-wrap gap-2">
              {OPEN_POINT_FILTERS.map((f) => {
                const count = peopleMissing(rows, f.id).length;
                return count > 0 && (
                  <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setChosen(f.id)} className={`chip ${filter === f.id ? "chip-on" : "chip-off"}`}>
                    {f.label} {count}
                  </button>
                );
              })}
            </div>
          )}
          <SheetRows label="Mensen">
            {shown.map((r) => (
              <li key={r.person.name}>
                <label className="flex min-h-14 cursor-pointer items-center gap-3 px-5 py-2.5">
                  <UserAvatar name={r.person.name} user={r.person.user} className="h-9 w-9 shrink-0 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-ink">{r.person.name}</span>
                    <span className="block text-[13px] text-ink-2">{openPointsLine(r)}</span>
                  </span>
                  <input
                    type="checkbox"
                    className="cb shrink-0"
                    checked={isPicked(r.person.name)}
                    onChange={(e) => setToggled({ ...toggled, [r.person.name]: e.target.checked })}
                    aria-label={`${r.person.name} herinneren`}
                  />
                </label>
              </li>
            ))}
          </SheetRows>
        </>
      )}
    </TripSheet>
  );
}
