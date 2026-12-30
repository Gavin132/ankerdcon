import { useState, type ElementType, type ReactNode } from "react";
import { AlertTriangle, ChevronRight, Info, Megaphone, X } from "lucide-react";
import { useActiveAnnouncements } from "../../hooks/useAnnouncements";
import { TripSheet } from "../trip/TripSheet";
import { sortAnnouncements } from "../../utils/announcements";
import { formatDate } from "../../utils/format";
import { toastUndo } from "../../store/toast.store";
import type { Announcement, AnnouncementSeverity } from "../../types";

const DISMISSED_KEY = "ankerd-dismissed-announcements";

function getDismissedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_KEY);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

function persistDismissedIds(ids: Set<string>) {
  try {
    localStorage.setItem(DISMISSED_KEY, JSON.stringify([...ids]));
  } catch {}
}

// Info is a quiet strip (the loudest element on every page should not be a notice); warning is amber with dark
// text (white on amber was 2.1:1); urgent keeps rose with white text.
const SEVERITY_STYLE: Record<AnnouncementSeverity, { bar: string; hover: string; icon: ElementType }> = {
  info:    { bar: "border-b-1.5 border-line bg-sunken text-ink", hover: "hover:bg-ink/5", icon: Info },
  warning: { bar: "bg-warn-fill text-warn-on", hover: "hover:bg-scrim/10", icon: AlertTriangle },
  urgent:  { bar: "bg-bad-fill text-bad-on", hover: "hover:bg-scrim/10", icon: Megaphone },
};

/** Site-wide announcement bar, shown above the header on every page: the most urgent one, with a count when there
 * are more, so the top of a phone screen is never more than one bar. Opening it shows them all. `fallback` shows
 * instead when there is none (the "what's new" strip). */
export function AnnouncementBanner({ fallback = null }: { fallback?: ReactNode }) {
  const { data: announcements } = useActiveAnnouncements();
  const [dismissed, setDismissed] = useState<Set<string>>(getDismissedIds);
  // What the sheet lists is kept while it slides away, so it does not empty out on its way down.
  const [shown, setShown] = useState<Announcement[]>([]);
  const [sheetOpen, setSheetOpen] = useState(false);

  const visible = sortAnnouncements((announcements ?? []).filter((a) => !dismissed.has(a.id)));
  if (visible.length === 0) return <>{fallback}</>;

  function setHidden(id: string, hidden: boolean) {
    setDismissed((prev) => {
      const next = new Set(prev);
      if (hidden) next.add(id);
      else next.delete(id);
      persistDismissedIds(next);
      return next;
    });
  }

  // One tap on a small cross and the message is gone for good, so there is a way back.
  function dismiss(id: string) {
    setHidden(id, true);
    toastUndo("Aankondiging verborgen.", () => setHidden(id, false));
  }

  const [first] = visible;
  const more = visible.length - 1;
  const { bar, hover, icon: Icon } = SEVERITY_STYLE[first.severity];

  return (
    <div>
      <div className={bar}>
        {/* On a phone with a notch (installed app) the bar starts under it. */}
        <div style={{ height: "env(safe-area-inset-top, 0px)" }} />
        <div className="flex items-center gap-1 px-4 md:px-8 lg:px-10">
          {/* Opens the full message: a long one is cut off after two lines. The close button is a sibling,
              not inside this one (a button in a button is not valid and breaks keyboard and screen readers). */}
          <button
            type="button"
            onClick={() => { setShown(visible); setSheetOpen(true); }}
            className={`flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-md py-2 text-left transition-colors ${hover}`}
          >
            <Icon size={16} className="shrink-0" />
            <p className="line-clamp-2 min-w-0 flex-1 text-xs font-semibold leading-snug">{first.message}</p>
            {more > 0 && (
              <span className="shrink-0 text-xs font-semibold tabular-nums">
                {more === 1 ? "en nog 1" : `en nog ${more}`}
              </span>
            )}
            <ChevronRight size={16} className="shrink-0 opacity-70" />
          </button>
          {first.dismissible && (
            <button
              type="button"
              onClick={() => dismiss(first.id)}
              aria-label="Niet meer tonen"
              title="Niet meer tonen"
              className={`hit-area -mr-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md transition-colors ${hover}`}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      <TripSheet open={sheetOpen} onClose={() => setSheetOpen(false)} title={shown.length > 1 ? "Aankondigingen" : "Aankondiging"}>
        <ul className="divide-y divide-line">
          {shown.map((a) => (
            <li key={a.id} className="py-3 first:pt-0 last:pb-0">
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-2">{a.message}</p>
              <div className="mt-1.5 flex items-center justify-between gap-3">
                {/* When and by whom, so an old notice can be told from a new one. */}
                <p className="text-[12px] text-ink-3">
                  {[a.created_at && formatDate(a.created_at), a.created_by && `van ${a.created_by}`].filter(Boolean).join(" · ")}
                </p>
                {a.dismissible && !dismissed.has(a.id) && (
                  <button type="button" onClick={() => dismiss(a.id)} className="hit-area shrink-0 text-[12.5px] font-semibold text-brand-text hover:underline">
                    Niet meer tonen
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </TripSheet>
    </div>
  );
}
