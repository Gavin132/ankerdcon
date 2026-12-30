import { useId, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

interface Props {
  label: string;
  /** What is filled in now, so it need not be opened to be read. Empty: "Toevoegen". */
  answer?: ReactNode;
  /** The word when nothing is filled in and "Toevoegen" is wrong ("Kiezen"). */
  emptyLabel?: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}

/**
 * A question of a form that already has an answer, or may stay without one: one row with the answer, and the field opens
 * under it. The field stays mounted, so what was typed is kept. Put them in <SheetRows>.
 */
export function ClosedRow({ label, answer, emptyLabel = "Toevoegen", open, onToggle, children }: Props) {
  const id = useId();
  return (
    <li>
      <button type="button" onClick={onToggle} aria-expanded={open} aria-controls={id} className="flex min-h-[52px] w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-sunken">
        <span className="shrink-0 text-[15px] text-ink">{label}</span>
        <span className={`min-w-0 flex-1 truncate text-right text-[15px] font-semibold ${answer ? "text-ink" : "text-brand-text"}`}>
          {open ? "" : answer || emptyLabel}
        </span>
        <ChevronDown size={16} aria-hidden className={`shrink-0 text-ink-3 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <div id={id} hidden={!open} className="space-y-4 px-5 pb-5 pt-1">{children}</div>
    </li>
  );
}
