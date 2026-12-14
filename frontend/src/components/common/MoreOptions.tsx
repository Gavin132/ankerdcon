import { ChevronDown } from "lucide-react";

interface Props {
  open: boolean;
  onToggle: () => void;
  /** What the closed fields hold now, so nothing filled in for the member stays unseen. */
  summary?: string;
  children: React.ReactNode;
}

/** The rarely used fields of a form, folded away. They stay mounted, so what was typed is kept. */
export function MoreOptions({ open, onToggle, summary, children }: Props) {
  return (
    <>
      <button type="button" onClick={onToggle} aria-expanded={open} className="hit-area flex w-full items-center gap-2 text-left">
        <ChevronDown size={16} className={`shrink-0 text-ink-3 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
        <span className="shrink-0 text-[13px] font-semibold text-ink-2">Meer opties</span>
        {!open && summary && <span className="min-w-0 flex-1 truncate text-right text-xs text-ink-3">{summary}</span>}
      </button>
      <div hidden={!open} className="mt-4 space-y-4">{children}</div>
    </>
  );
}
