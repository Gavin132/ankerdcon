import { Check } from "lucide-react";
import { UserAvatar } from "../../../components/common/UserAvatar";
import { formatAmount } from "../../../utils/format";
import type { OpenPointsRow } from "../../../utils/openPoints";
import type { OpenPoint } from "../../../types";

const COLUMNS: { item: OpenPoint; label: string }[] = [
  { item: "ticket", label: "Ticket" },
  { item: "ride_there", label: "Rit heen" },
  { item: "ride_back", label: "Rit terug" },
  { item: "room", label: "Kamer" },
  { item: "payment", label: "Betaling" },
];

/** On a computer: who misses what, a person per row and a thing per column. Only what somebody misses has a column. */
export function OpenPointsTable({ all, rows, onOpen }: {
  /** Everybody with something open: decides the columns and the numbers above them. */
  all: OpenPointsRow[];
  /** Who is shown. */
  rows: OpenPointsRow[];
  onOpen: (name: string) => void;
}) {
  const missing = (item: OpenPoint) => all.filter((r) => r.items.includes(item)).length;
  const columns = COLUMNS.filter((c) => missing(c.item) > 0);
  return (
    <div className="card-surface overflow-hidden">
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="border-b border-line text-ink-2">
            <th scope="col" className="px-5 py-3 font-semibold">Naam</th>
            {columns.map((c) => <th key={c.item} scope="col" className="px-3 py-3 font-semibold">{c.label} <span className="font-normal tabular-nums">({missing(c.item)})</span></th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            // The whole row is easy to hit with a mouse; the name is the button for the keyboard and a screen reader.
            <tr key={r.person.name} onClick={() => onOpen(r.person.name)} className="cursor-pointer transition-colors hover:bg-sunken">
              <th scope="row" className="px-5 py-2 font-normal">
                <button type="button" title="Herinneren" className="flex items-center gap-3 text-left text-[15px] font-semibold text-ink">
                  <UserAvatar name={r.person.name} user={r.person.user} className="h-8 w-8 text-xs" />
                  {r.person.name}
                </button>
              </th>
              {columns.map((c) => (
                <td key={c.item} className="px-3 py-2">
                  {r.items.includes(c.item)
                    ? <span className="pill bg-warn-soft text-warn">{c.item === "payment" ? formatAmount(r.owes) : "Mist"}</span>
                    : <Check size={16} className="text-ok" aria-label="In orde" />}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
