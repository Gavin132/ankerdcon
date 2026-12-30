import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, type LucideIcon } from "lucide-react";

interface TripTileProps {
  icon: LucideIcon;
  label: string;
  /** Your own answer in one line: "4 auto's", "Jij slaapt in kamer 214". */
  summary?: ReactNode;
  /** Opens this page, or the sheet over this page it stands for. */
  to?: string;
  /** Opens something in place instead of navigating. */
  onOpen?: () => void;
  /** Beside the label, e.g. how many people still miss a ride. */
  pill?: ReactNode;
  /** A small button at the end, e.g. the upload button. It takes the place of the chevron. */
  action?: ReactNode;
  /** Only what a line of text cannot say: the bars of a ticket vote, the photos. */
  children?: ReactNode;
}

/** Makes the label's own link or button cover the whole row, so the row is one tap target without being an interactive
 * element that holds other interactive ones. Whatever has to stay tappable on top of it (the pill, the upload button,
 * a photo) is `relative` and comes later in the DOM. */
const STRETCH = "after:absolute after:inset-0 after:content-['']";

/** One part of the event on its page: a plain row with the answer in it. Changing things happens where it leads. */
export function TripTile({ icon: Icon, label, summary, to, onOpen, pill, action, children }: TripTileProps) {
  return (
    <div className={`group relative px-4 py-3.5 transition-colors ${to || onOpen ? "hover:bg-sunken" : ""}`}>
      <div className="flex items-center gap-3">
        <Icon size={20} className="shrink-0 text-ink-3" />
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold leading-snug text-ink">
            {to ? <Link to={to} className={STRETCH}>{label}</Link>
              : onOpen ? <button type="button" onClick={onOpen} className={`text-left ${STRETCH}`}>{label}</button>
              : label}
          </h3>
          {summary && <p className="line-clamp-2 break-words text-[13px] leading-snug text-ink-2">{summary}</p>}
        </div>
        {/* What is no button lets the tap through to the row. */}
        {(pill || action) && (
          <span className="pointer-events-none relative flex shrink-0 items-center gap-2 [&>a]:pointer-events-auto [&>button]:pointer-events-auto">
            {pill}
            {action}
          </span>
        )}
        {(to || onOpen) && !action && <ChevronRight size={16} className="shrink-0 text-ink-3" />}
      </div>
      {children && <div className="mt-2.5 space-y-2 pl-8">{children}</div>}
    </div>
  );
}

/** How many people miss something. Neutral: a warning colour on this page is only for what you have to do yourself. */
export function TilePill({ children }: { children: ReactNode }) {
  return <span className="pill pill-neutral shrink-0">{children}</span>;
}
