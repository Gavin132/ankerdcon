import { useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { CheckCircle2, Copy } from "lucide-react";
import { Button } from "../common/Button";
import { DiscordIcon } from "../common/DiscordIcon";
import { EmptyState } from "../common/EmptyState";
import { UserAvatar } from "../common/UserAvatar";
import { remindPeople } from "../../services/admin.service";
import { toast } from "../../store/toast.store";
import { errorText } from "../../utils/errorText";
import { formatAmount } from "../../utils/format";
import { matchesFilter, openPointsText, type OpenPointsFilter, type OpenPointsRow } from "../../utils/openPoints";
import { useMyNames } from "../../hooks/useUsers";
import { isOwnName } from "../../utils/people";
import type { Trip } from "../../utils/trips";

const FILTERS: { id: OpenPointsFilter; label: string }[] = [
  { id: "all", label: "Alles" },
  { id: "ticket", label: "Ticket" },
  { id: "ride", label: "Rit" },
  { id: "room", label: "Kamer" },
  { id: "payment", label: "Betaling" },
];

/**
 * For admins: everybody who still has something to arrange for this event, to remind them or to copy their names. Two
 * parts, because the sheet has its buttons at the bottom and the event's page in Beheer has them above the list.
 */
export function useOpenPointsList(trip: Trip, rows: OpenPointsRow[], initialFilter: OpenPointsFilter = "all") {
  const { myNames } = useMyNames();
  const [chosen, setFilter] = useState<OpenPointsFilter>(initialFilter);
  // Nobody misses it (any more): its chip is gone, so show everything instead of an empty list.
  const filter = rows.some((r) => r.items.some((i) => matchesFilter(i, chosen))) ? chosen : "all";
  // Who is left out by hand; everyone else on the list is in, but yourself: you need no message from yourself.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);

  const shown = useMemo(
    () => rows.map((r) => ({ ...r, items: r.items.filter((i) => matchesFilter(i, filter)) })).filter((r) => r.items.length > 0),
    [rows, filter],
  );
  const isPicked = (name: string) => toggled[name] ?? !isOwnName(myNames, name);
  const picked = shown.filter((r) => isPicked(r.person.name));

  const remind = useMutation({
    mutationFn: () => remindPeople(trip.id, picked.map((r) => ({ name: r.person.name, items: r.items }))),
    onSuccess: ({ sent, unreachable }) => {
      setConfirming(false);
      const who = `${sent} ${sent === 1 ? "persoon krijgt" : "mensen krijgen"} een bericht op Discord.`;
      toast(sent > 0 ? "success" : "error", unreachable.length > 0 ? `${who} Niet bereikt: ${unreachable.join(", ")}.` : who);
    },
    onError: (e) => toast("error", errorText(e, "Kon geen herinnering sturen. Probeer opnieuw.")),
  });

  async function copyNames() {
    try {
      await navigator.clipboard.writeText(picked.map((r) => r.person.name).join(", "));
      toast("success", `${picked.length} ${picked.length === 1 ? "naam" : "namen"} gekopieerd.`);
    } catch {
      toast("error", "Kon de namen niet kopiëren.");
    }
  }

  const people = `${picked.length} ${picked.length === 1 ? "persoon" : "mensen"}`;
  const actions = shown.length > 0 && (
        confirming ? (
          <div className="space-y-2.5">
            <p className="text-[13.5px] text-ink">{people} {picked.length === 1 ? "krijgt" : "krijgen"} een persoonlijk bericht op Discord met wat er nog openstaat.</p>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" disabled={remind.isPending} onClick={() => setConfirming(false)}>Annuleren</Button>
              <Button className="flex-1" loading={remind.isPending} onClick={() => remind.mutate()}>Versturen</Button>
            </div>
          </div>
        ) : (
          <div className="flex gap-2">
            <button type="button" disabled={picked.length === 0} onClick={() => void copyNames()} className="btn-soft min-w-0 flex-1 !px-2">
              <Copy size={16} /> Kopieer namen
            </button>
            <Button className="min-w-0 flex-1 !px-2" disabled={picked.length === 0} onClick={() => setConfirming(true)}>
              <DiscordIcon size={16} /> Herinner ({picked.length})
            </Button>
          </div>
        )
  );
  const list = rows.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={22} />} title="Iedereen is klaar" description="Niemand mist nog een ticket, rit of kamer, en alles is betaald." />
      ) : (
        <>
          <div role="group" aria-label="Wat ontbreekt" className="mb-2 flex flex-wrap gap-1.5">
            {FILTERS.map((f) => {
              const count = rows.filter((r) => r.items.some((i) => matchesFilter(i, f.id))).length;
              if (count === 0) return null;
              return (
                <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setConfirming(false); }} className={`chip ${filter === f.id ? "chip-on" : "chip-off"}`}>
                  {f.label} {count}
                </button>
              );
            })}
          </div>
          <ul className="divide-y divide-line">
            {shown.map(({ person, items, owes }) => (
              <li key={person.name}>
                <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2.5">
                  <UserAvatar name={person.name} user={person.user} className="h-9 w-9 shrink-0 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold text-ink">{person.name}</span>
                    <span className="block text-[13px] text-ink-2">
                      {openPointsText(items)}{items.includes("payment") && ` (${formatAmount(owes)})`}
                    </span>
                  </span>
                  <input
                    type="checkbox"
                    className="cb shrink-0"
                    checked={isPicked(person.name)}
                    onChange={(e) => { setToggled({ ...toggled, [person.name]: e.target.checked }); setConfirming(false); }}
                    aria-label={`${person.name} herinneren`}
                  />
                </label>
              </li>
            ))}
          </ul>
        </>
      );

  return { list, actions, reset: () => setConfirming(false) };
}
