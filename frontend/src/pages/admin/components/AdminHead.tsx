import { useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Check, ChevronDown } from "lucide-react";
import { SheetRows } from "../../../components/trip/SheetRow";
import { TripSheet } from "../../../components/trip/TripSheet";
import { sectionOf } from "../constants";

/**
 * The title of a page in Beheer, with at most its one main button next to it (and "Opties"). When the section has more pages,
 * the title is the switch between them, the way the name of an event switches to another event.
 */
export function AdminHead({ title, children }: { title: string; children?: ReactNode }) {
  const { pathname } = useLocation();
  const section = sectionOf(pathname);
  const [open, setOpen] = useState(false);
  const canSwitch = !!section && section.pages.length > 1;
  const face = "font-display text-[clamp(23px,7.7vw,30px)] font-extrabold uppercase leading-[0.95] text-ink md:text-[42px]";

  return (
    <div className="flex min-h-11 items-center gap-1">
      <h1 className={`min-w-0 flex-1 ${face}`}>
        {canSwitch ? (
          <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" className="hit-area relative inline-flex max-w-full items-center gap-2 text-left uppercase">
            <span className="min-w-0 break-words">{title}</span>
            <ChevronDown size={20} className="shrink-0 text-ink-3" aria-hidden />
          </button>
        ) : title}
      </h1>
      {children}
      {canSwitch && (
        <TripSheet open={open} onClose={() => setOpen(false)} title={section.label}>
          <SheetRows>
            {section.pages.map((p) => (
              <li key={p.path}>
                <Link to={p.path} replace onClick={() => setOpen(false)} aria-current={p.path === pathname ? "page" : undefined} className="flex min-h-[52px] items-center gap-3 px-5 py-2.5 transition-colors hover:bg-sunken">
                  <span className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{p.label}</span>
                  {p.path === pathname && <Check size={18} className="shrink-0 text-brand-text" aria-hidden />}
                </Link>
              </li>
            ))}
          </SheetRows>
        </TripSheet>
      )}
    </div>
  );
}
