import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowUp, ChevronRight, SlidersHorizontal } from "lucide-react";
import { EmptyState } from "../../../components/common/EmptyState";
import { SheetRow, SheetRows } from "../../../components/trip/SheetRow";
import { TripSheet } from "../../../components/trip/TripSheet";
import { useBackClose } from "../../../hooks/useBackClose";
import { askConfirm } from "../../../store/confirm.store";
import { countOf } from "../../../utils/format";
import { AdminHead } from "./AdminHead";
import { AdminSearch } from "./AdminSearch";

/** Rows shown before "Toon meer". */
const FIRST = 24;
/** On a computer two rows beside each other: less scrolling, and the value stays near its name. */
const TWO_COLUMNS = "xl:grid xl:grid-cols-2 xl:gap-px xl:divide-y-0 xl:bg-line xl:[&>*:last-child:nth-child(odd)]:col-span-2 xl:[&>*]:bg-surface";
/** A list that fits on a screen needs no search field. */
const SEARCH_FROM = 11;

export interface AdminRow {
  title: string;
  /** One quiet line under the title. */
  sub?: ReactNode;
  /** The one thing worth seeing at a glance: a time, "vol", "tijdelijk". Leave it out for the normal case. */
  right?: ReactNode;
  /** A face or a picture. All rows of a list have one, or none. */
  lead?: ReactNode;
  /** A switch: the only control a row may have besides being tapped. */
  control?: ReactNode;
  faded?: boolean;
}

export interface AdminOption {
  label: string;
  hint?: string;
  onClick: () => void;
}

interface Props<T> {
  /** Above the rows: totals, or a switch between two lists. */
  top?: ReactNode;
  /** Left out inside an event's page, which has its own title. */
  title?: string;
  items: T[];
  /** "rit", "ritten": for the search field, the empty list and what is selected. */
  noun: [string, string];
  isLoading?: boolean;
  idOf: (item: T) => string;
  row: (item: T) => AdminRow;
  /** A tap on the row opens the item… */
  onOpen?: (item: T) => void;
  /** …or goes to its own page. */
  linkOf?: (item: T) => string | undefined;
  /** The heading an item is under; items come in the order of the list. */
  groupOf?: (item: T) => string;
  matches?: (item: T, query: string) => boolean;
  onNew?: () => void;
  newLabel?: string;
  /** What the list can be narrowed to, in the sheet behind "Opties". */
  filters?: ReactNode;
  /** Says what the list hides ("Alleen terug"); always in sight while it does. */
  filterText?: string | null;
  onClearFilter?: () => void;
  options?: AdminOption[];
  /** Switches on "Meerdere selecteren". */
  onDeleteMany?: (ids: string[]) => Promise<void>;
  /** Other things to do with the selected rows; `done` ends the selecting. */
  bulkActions?: (ids: string[], done: () => void) => ReactNode;
  /** Switches on "Volgorde wijzigen". */
  onMove?: (index: number, by: -1 | 1) => void;
  moveHint?: string;
  emptyIcon: ReactNode;
  emptyTitle?: string;
  emptyText?: string;
  /** Beside something else already: one column on a computer too. */
  single?: boolean;
}

/**
 * Every list in Beheer: the title with one button, a search field when the list is long, and rows without buttons of their
 * own. A tap opens the item, and that is where it is changed or deleted. Filters, rare actions, selecting and sorting are
 * behind one button, "Opties". Nothing scrolls sideways. See docs/design-system.md#beheer.
 */
export function AdminList<T>({
  title, top, items, noun, isLoading, idOf, row, onOpen, linkOf, groupOf, matches, onNew, newLabel, filters, filterText, onClearFilter,
  options = [], onDeleteMany, bulkActions, onMove, moveHint, emptyIcon, emptyTitle, emptyText, single,
}: Props<T>) {
  const [query, setQuery] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [mode, setMode] = useState<"open" | "select" | "move">("open");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const canSearch = !!matches && (items.length >= SEARCH_FROM || !!query);
  const q = canSearch && mode !== "move" ? query.trim().toLowerCase() : "";
  const found = q && matches ? items.filter((i) => matches(i, q)) : items;
  const shown = showAll || mode !== "open" ? found : found.slice(0, FIRST);
  // What was deleted or filtered away meanwhile is not selected any more.
  const selected = picked.filter((id) => items.some((i) => idOf(i) === id));

  const allPicked = found.length > 0 && found.every((i) => selected.includes(idOf(i)));

  const stop = () => { setMode("open"); setPicked([]); };
  // The phone's back gesture ends the selecting or sorting, not the page.
  useBackClose(mode !== "open", stop);
  const start = (next: "select" | "move") => { setOptionsOpen(false); if (next === "move") setQuery(""); setMode(next); };

  async function deleteSelected() {
    if (!onDeleteMany) return;
    const ok = await askConfirm({
      title: `${countOf(selected.length, noun[0], noun[1])} verwijderen?`,
      message: "Dit kan niet ongedaan worden gemaakt.",
      confirmLabel: "Verwijderen",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await onDeleteMany(selected);
      stop();
    } catch {
      // The page has said what went wrong; the selection stays, to try again.
    } finally {
      setBusy(false);
    }
  }

  const more: AdminOption[] = [
    ...options.map((o) => ({ ...o, onClick: () => { setOptionsOpen(false); o.onClick(); } })),
    ...(onMove && items.length > 1 ? [{ label: "Volgorde wijzigen", onClick: () => start("move") }] : []),
    ...((onDeleteMany || bulkActions) && items.length > 1 ? [{ label: "Meerdere selecteren", onClick: () => start("select") }] : []),
  ];
  const optionsButton = (!!filters || more.length > 0) && (
    <button type="button" className="icon-btn !h-11 !w-11" aria-label="Opties" title="Opties" onClick={() => setOptionsOpen(true)}>
      <SlidersHorizontal size={18} />
    </button>
  );
  const newButton = onNew && (
    <button type="button" className="btn-primary shrink-0 px-4" aria-label={newLabel} onClick={onNew}>Nieuw</button>
  );

  const groups: { heading: string | null; rows: T[] }[] = [];
  for (const item of shown) {
    const heading = groupOf && mode !== "move" ? groupOf(item) : null;
    const last = groups[groups.length - 1];
    if (last && last.heading === heading) last.rows.push(item);
    else groups.push({ heading, rows: [item] });
  }

  function renderRow(item: T) {
    const id = idOf(item);
    const r = row(item);
    const body = (
      <>
        {r.lead}
        <span className={`min-w-0 flex-1 ${r.faded ? "opacity-60" : ""}`}>
          <span className="line-clamp-2 break-words text-[15px] font-semibold leading-snug text-ink">{r.title}</span>
          {r.sub && <span className="block truncate text-[13px] leading-snug text-ink-2">{r.sub}</span>}
        </span>
        {r.right && <span className="max-w-[40%] shrink-0 truncate text-right text-[13px] tabular-nums text-ink-2">{r.right}</span>}
      </>
    );
    const cls = "flex min-h-14 w-full min-w-0 flex-1 items-center gap-3 px-4 py-2.5 text-left";
    if (mode === "select") {
      const on = selected.includes(id);
      return (
        <li key={id}>
          <label className={`${cls} cursor-pointer ${on ? "bg-brand-soft/60" : ""}`}>
            <input type="checkbox" className="cb" checked={on} onChange={() => setPicked(on ? selected.filter((x) => x !== id) : [...selected, id])} />
            {body}
          </label>
        </li>
      );
    }
    if (mode === "move") {
      const index = items.indexOf(item);
      return (
        <li key={id} className={cls}>
          {body}
          <button type="button" className="icon-btn" aria-label={`${r.title} omhoog`} disabled={index === 0} onClick={() => onMove?.(index, -1)}><ArrowUp size={18} /></button>
          <button type="button" className="icon-btn" aria-label={`${r.title} omlaag`} disabled={index === items.length - 1} onClick={() => onMove?.(index, 1)}><ArrowDown size={18} /></button>
        </li>
      );
    }
    const link = linkOf?.(item);
    const hover = "transition-colors hover:bg-sunken";
    const chevron = !r.control && <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden />;
    return (
      <li key={id} className="flex items-center">
        {link ? <Link to={link} className={`${cls} ${hover}`}>{body}{chevron}</Link>
          : onOpen ? <button type="button" onClick={() => onOpen(item)} className={`${cls} ${hover}`}>{body}{chevron}</button>
          : <div className={cls}>{body}</div>}
        {r.control && <span className="shrink-0 pr-4">{r.control}</span>}
      </li>
    );
  }

  return (
    <div className="space-y-4">
      {mode === "open" ? (
        <>
          {title ? (
            <AdminHead title={title}>{!canSearch && optionsButton}{newButton}</AdminHead>
          ) : (newButton || (!canSearch && optionsButton)) && (
            <div className="flex items-center justify-end gap-1">{!canSearch && optionsButton}{newButton}</div>
          )}
          {top}
          {canSearch && (
            <div className="flex items-center gap-1">
              <AdminSearch value={query} onChange={setQuery} placeholder={`Zoek in ${countOf(items.length, noun[0], noun[1])}`} />
              {optionsButton}
            </div>
          )}
          {filterText && (
            <p className="flex items-center justify-between gap-3 text-[13px] text-ink-2">
              <span className="min-w-0">{filterText}</span>
              <button type="button" onClick={onClearFilter} className="hit-area shrink-0 font-semibold text-brand-text hover:underline">Wissen</button>
            </p>
          )}
        </>
      ) : (
        <div className="sticky top-0 z-10 -mx-4 space-y-2 bg-paper px-4 py-2 sm:mx-0 sm:px-0">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <p className="font-display text-[26px] font-extrabold uppercase leading-none text-ink">
              {mode === "move" ? "Volgorde" : `${selected.length} geselecteerd`}
            </p>
            <button type="button" className="btn-primary px-4" onClick={stop}>Klaar</button>
          </div>
          {mode === "select" && canSearch && <AdminSearch value={query} onChange={setQuery} placeholder={`Zoek in ${countOf(items.length, noun[0], noun[1])}`} />}
          {mode === "move" ? moveHint && <p className="text-[13px] text-ink-2">{moveHint}</p> : (
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-soft flex-1 px-3" onClick={() => setPicked(allPicked ? selected.filter((id) => !found.some((i) => idOf(i) === id)) : [...new Set([...selected, ...found.map(idOf)])])}>
                {allPicked ? "Geen" : "Alles"}
              </button>
              {selected.length > 0 && bulkActions?.(selected, stop)}
              {onDeleteMany && (
                <button type="button" className="btn-danger-soft flex-1 px-3" disabled={selected.length === 0 || busy} onClick={() => void deleteSelected()}>
                  {busy ? "Bezig…" : "Verwijderen"}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {isLoading ? (
        <div className="card-surface space-y-3 p-3" aria-busy="true" aria-label="Laden…">
          {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-sunken" />)}
        </div>
      ) : found.length === 0 ? (
        <div className="card-surface">
          <EmptyState
            compact
            icon={emptyIcon}
            title={q || filterText ? `Geen ${noun[1]} gevonden` : (emptyTitle ?? `Nog geen ${noun[1]}`)}
            description={q || filterText ? undefined : emptyText}
          />
        </div>
      ) : (
        groups.map((g, i) => (
          <section key={`${g.heading}-${i}`} className="space-y-2">
            {g.heading && <h2 className="section-label">{g.heading}</h2>}
            <ul className={`card-surface divide-y divide-line overflow-hidden ${!single && mode !== "move" && g.rows.length > 1 ? TWO_COLUMNS : ""}`}>{g.rows.map(renderRow)}</ul>
          </section>
        ))
      )}

      {found.length > shown.length && (
        <button type="button" className="btn-soft w-full" onClick={() => setShowAll(true)}>Toon meer ({found.length - shown.length})</button>
      )}

      <TripSheet open={optionsOpen} onClose={() => setOptionsOpen(false)} title="Opties">
        <div className="space-y-6">
          {filters}
          {more.length > 0 && (
            <SheetRows>
              {more.map((o) => <SheetRow key={o.label} title={o.label} sub={o.hint} onClick={o.onClick} />)}
            </SheetRows>
          )}
        </div>
      </TripSheet>
    </div>
  );
}

/** One choice in the "Opties" sheet: a name and the values as chips that wrap. */
export function AdminFilter({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string; onChange: (value: string) => void }) {
  return (
    <div role="group" aria-label={label}>
      <p className="field-label">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={`chip ${value === o.value ? "chip-on" : "chip-off"}`}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
