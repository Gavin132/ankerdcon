import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { SheetRows } from "../../../components/trip/SheetRow";

/** A short list on an event's page: a heading and the same rows as in a sheet (`SheetRow`), in one card. */
export function AdminRows({ label, children }: { label?: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      {label && <h2 className="section-label">{label}</h2>}
      <div className="card-surface overflow-hidden"><SheetRows label={label} className="!mx-0">{children}</SheetRows></div>
    </section>
  );
}

/** Text that is a choice ("Heen, di 19 jan ▾"): the phone's own picker lies over it. */
export function AdminPick<T extends string>({ label, value, options, onChange, children }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void; children?: ReactNode }) {
  return (
    <div className="relative flex min-h-11 w-full min-w-0 items-center gap-2 rounded-xl border-1.5 border-line bg-surface px-4 focus-within:border-brand-text">
      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-ink">{children ?? options.find((o) => o.value === value)?.label}</span>
      <ChevronDown size={18} className="shrink-0 text-ink-3" aria-hidden />
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className="absolute inset-0 h-full w-full cursor-pointer text-base opacity-0">
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </div>
  );
}

/** Back from a part of a tab ("Alle ritten") to the tab itself. */
export function AdminBack({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="hit-area -ml-1 inline-flex items-center gap-1 text-[15px] font-semibold text-brand-text">
      <ChevronLeft size={18} /> {label}
    </button>
  );
}
