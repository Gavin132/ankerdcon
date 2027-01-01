import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";

/** Rows of a sheet: a hairline between equal rows, no box around them. The rows reach the edges, so a tinted one fills the width. */
export function SheetRows({ children, className = "", label }: { children: ReactNode; className?: string; label?: string }) {
  return <ul aria-label={label} className={`sheet-rows -mx-5 ${className}`}>{children}</ul>;
}

interface RowProps {
  /** A time, a room number or a face. Every row of a list has one, or none has. */
  lead?: ReactNode;
  title: ReactNode;
  /** One quiet line under the title; more only when it says something you need. */
  sub?: ReactNode;
  /** One thing: a value or a word ("vol"). A button goes in `action`. */
  right?: ReactNode;
  /** The one button of the row ("Instappen"): beside the row's own tap, never inside it. */
  action?: ReactNode;
  /** Your own ride, room or cosplay: the soft blue row. */
  mine?: boolean;
  /** Tapping the row does something: it gets a chevron. */
  onClick?: () => void;
  to?: string;
  /** For a row that opens in place. */
  expanded?: boolean;
  /** What a row that opens in place shows. */
  children?: ReactNode;
  disabled?: boolean;
}

/** One row in a sheet, used for everything that is a list or an answer already given. See docs/design-system.md#sheets. */
export function SheetRow({ lead, title, sub, right, action, mine, onClick, to, expanded, children, disabled }: RowProps) {
  const body = (
    <>
      {lead}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] font-semibold leading-snug text-ink">{title}</span>
        {sub && <span className="block break-words text-[13px] leading-snug text-ink-2">{sub}</span>}
      </span>
      {right !== undefined && right !== null && right !== false && <span className="max-w-[55%] shrink-0 text-right text-[13px] tabular-nums text-ink-2">{right}</span>}
      {/* Down: it opens in place, like a closed row in a form. To the right: it leads somewhere else. */}
      {(onClick || to) && !action && (expanded === undefined
        ? <ChevronRight size={16} aria-hidden className="shrink-0 text-ink-3" />
        : <ChevronDown size={16} aria-hidden className={`shrink-0 text-ink-3 transition-transform ${expanded ? "rotate-180" : ""}`} />
      )}
    </>
  );
  const cls = "flex min-h-[52px] w-full min-w-0 flex-1 items-center gap-3 px-5 py-2.5 text-left";
  const hover = mine ? "" : "transition-colors hover:bg-sunken";
  return (
    <li className={mine ? "bg-brand-soft" : ""}>
      <div className={action ? "flex items-center" : ""}>
      {to ? <Link to={to} className={`${cls} ${hover}`}>{body}</Link>
        : onClick ? <button type="button" onClick={onClick} disabled={disabled} aria-expanded={expanded} className={`${cls} ${hover} disabled:opacity-50`}>{body}</button>
        : <div className={cls}>{body}</div>}
      {action && <div className="shrink-0 pr-5">{action}</div>}
      </div>
      {children}
    </li>
  );
}
