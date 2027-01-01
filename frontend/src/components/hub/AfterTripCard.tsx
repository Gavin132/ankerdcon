import { useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Camera, ChevronRight, Wallet, X } from "lucide-react";
import { routes } from "../../config/routes";
import { listItem } from "../../utils/motion";
import { justOver } from "../../utils/trips";
import type { CalendarEvent } from "../../types";

const HIDDEN_KEY = "after-trip-hidden";
const readHidden = () => {
  try {
    return localStorage.getItem(HIDDEN_KEY);
  } catch {
    return null;
  }
};

const ROW = "flex min-h-12 items-center gap-3 px-4 py-2.5 hover:bg-sunken";

/**
 * Hub, the two weeks after a trip you were on: its photos and its costs, which otherwise sit behind the trip in the
 * Agenda while the Hub already shows the next one. It can be put away, on this phone.
 */
export function AfterTripCard({ events, myNames, className = "" }: { events: CalendarEvent[]; myNames: string[]; className?: string }) {
  const [hidden, setHidden] = useState(readHidden);
  const trip = justOver(events, myNames);
  if (!trip || hidden === trip.id) return null;

  function hide() {
    if (!trip) return;
    setHidden(trip.id);
    try {
      localStorage.setItem(HIDDEN_KEY, trip.id);
    } catch {
      // Storage blocked: it comes back on the next visit.
    }
  }

  return (
    <motion.section variants={listItem} className={`card-surface overflow-hidden ${className}`} aria-labelledby="after-trip">
      <div className="flex items-center gap-2 py-1.5 pl-4 pr-2">
        <h2 id="after-trip" className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{trip.title} zit erop</h2>
        <button type="button" onClick={hide} aria-label="Verbergen" className="icon-btn"><X size={16} /></button>
      </div>
      <div className="divide-y divide-line border-t border-line">
        <Link to={routes.trip.view(trip.id, "photos")} className={ROW}>
          <Camera size={18} className="shrink-0 text-ink" />
          <span className="min-w-0 flex-1 text-[13.5px] font-semibold text-ink">Foto's bekijken en toevoegen</span>
          <ChevronRight size={16} className="shrink-0 text-ink-3" />
        </Link>
        <Link to={routes.tripExpenses.view(trip.id)} className={ROW}>
          <Wallet size={18} className="shrink-0 text-ink" />
          <span className="min-w-0 flex-1 text-[13.5px] font-semibold text-ink">Kosten invullen en afrekenen</span>
          <ChevronRight size={16} className="shrink-0 text-ink-3" />
        </Link>
      </div>
    </motion.section>
  );
}
