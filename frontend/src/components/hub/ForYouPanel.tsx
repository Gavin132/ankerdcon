import { isOwnName } from "../../utils/people";
import { useTransportAnswers } from "../../hooks/useRides";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import { Bus, CheckCheck, CalendarPlus, CheckCircle2, ChevronDown, ChevronRight, UtensilsCrossed, Wallet } from "lucide-react";
import { listItem } from "../../utils/motion";
import { routes } from "../../config/routes";
import { computeAllActions } from "../../utils/actionItems";
import { useSettleUp } from "../../hooks/useSettlements";
import { useRideCosts } from "../../hooks/useRideCosts";
import { useCurrentUser, useMyNames, useUsers } from "../../hooks/useUsers";
import { getRideStatus } from "../../utils/rides";
import { buildTrip, currentTripId, isTripOver, tripGaps } from "../../utils/trips";
import { formatAmount, formatDate, formatTime } from "../../utils/format";
import { useIsViewer } from "../../hooks/useIsViewer";
import { toDateKey, todayKey } from "../../utils/date";
import type { CalendarEvent, Expense, Meal, Ride } from "../../types";

interface ForYouPanelProps {
  events: CalendarEvent[];
  rides: Ride[];
  meals: Meal[];
  expenses: Expense[];
  myName: string | undefined;
  className?: string;
}

interface ForYouItem {
  key: string;
  tone: "bad" | "warn" | "info" | "calm";
  icon: React.ReactNode;
  title: string;
  /** Why it matters or what to do, e.g. "Je hebt nog 2 plekken vrij" (not where in the app it lives). */
  where: string;
  go: () => void;
}

const COLLAPSED_COUNT = 4;

// Only what is yours to fix gets a colour: no transport for you (bad) and money to pay (warn). The rest is neutral.
const TONE = {
  bad:  "icon-tile-bad",
  warn: "icon-tile-warn",
  info: "bg-sunken text-ink",
  calm: "bg-sunken text-ink",
};

function people(n: number) {
  return n === 1 ? "1 persoon heeft" : `${n} mensen hebben`;
}

/**
 * Hub › Voor jou: everything that needs doing, each item opening the place
 * where it's fixed. Replaces the old Acties banner and page — the fixing
 * itself happens in Event › Vervoer / Eten, the meal page or Financiën.
 */
export function ForYouPanel({ events, rides, meals, expenses, myName, className = "" }: ForYouPanelProps) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const { data: settleUp } = useSettleUp();
  const { data: me } = useCurrentUser();
  const { data: users = [] } = useUsers();
  const { myNames } = useMyNames();
  const { data: rideCosts } = useRideCosts();
  const viewer = useIsViewer();
  const items: ForYouItem[] = [];
  const hasTrips = events.length > 0;

  // ── The current trip's sign-up gaps ────────────────────────────────────────
  const tripId = currentTripId(events, myNames);
  const trip = tripId ? buildTrip(events, tripId) : null;
  const { data: answers = [] } = useTransportAnswers(trip?.id ?? "");
  const going = !!trip && trip.participants.some((p) => myNames.includes(p));
  if (trip && !isTripOver(trip) && !going) {
    items.push({
      key: "sign-up",
      tone: "calm",
      icon: <CalendarPlus size={16} />,
      title: `Ga je mee naar ${trip.title}?`,
      where: `${trip.dateRange} · kies je dagen`,
      go: () => navigate(routes.trip.view(trip.id)),
    });
  }
  if (trip && !isTripOver(trip) && going) {
    const gaps = tripGaps(trip, rides, meals, users, answers);
    const meMissing = gaps.transport.find((g) => g.name === myName);
    if (meMissing) {
      items.push({
        key: "me-transport",
        tone: "bad",
        icon: <Bus size={16} />,
        title: `Je hebt nog geen ${meMissing.items.length === 2 ? "heen- en terugrit" : meMissing.items[0] === "Heen" ? "heenrit" : "terugrit"}`,
        where: `${trip.title} · zeg hoe je gaat`,
        go: () => navigate(routes.trip.view(trip.id, "transport")),
      });
    }
    const othersMissing = gaps.transport.filter((g) => g.name !== myName);
    // Somebody else without a ride is yours to fix when your car goes their way, has room and has not left yet.
    const missing = (way: "Heen" | "Terug") => othersMissing.filter((g) => g.items.includes(way)).length;
    const myOpenCars = rides.filter(
      (r) => trip.eventIds.includes(r.linked_event_id ?? "") && myNames.includes(r.driver) && !r.is_full && !r.is_public_transport
        && r.direction !== "Restaurant" && missing(r.direction === "Inbound" ? "Heen" : "Terug") > 0
        && (r.time_known === false || !["recent", "past"].includes(getRideStatus(r.departure_time).status)),
    );
    const looking = othersMissing.filter((g) => myOpenCars.some((r) => g.items.includes(r.direction === "Inbound" ? "Heen" : "Terug"))).length;
    // Heen and terug are the same seats: the fullest car says how many can really come along.
    const free = Math.min(...myOpenCars.map((r) => r.seats_left));
    if (myOpenCars.length > 0) {
      items.push({
        key: "transport",
        tone: "calm",
        icon: <Bus size={16} />,
        title: `${looking === 1 ? "1 persoon zoekt" : `${looking} mensen zoeken`} nog een rit`,
        where: `${trip.title} · jij hebt nog ${free} ${free === 1 ? "plek" : "plekken"}`,
        go: () => navigate(routes.trip.view(trip.id, "transport")),
      });
    }
    if (myName && gaps.food.includes(myName)) {
      items.push({
        key: "food",
        tone: "calm",
        icon: <UtensilsCrossed size={16} />,
        title: "Je doet nog nergens aan mee",
        where: `${trip.title} · kies een activiteit`,
        go: () => navigate(routes.trip.view(trip.id)),
      });
    }
  }

  // ── Driving costs nobody can pay until you fill them in ───────────────────
  for (const sheet of rideCosts?.as_driver ?? []) {
    const driven = buildTrip(events, sheet.trip_id);
    if (!driven || sheet.amount || sheet.group.length === 0) continue;
    // From the last day on: before that the fuel is not bought yet.
    if (toDateKey(driven.days[driven.days.length - 1].date) > todayKey()) continue;
    items.push({
      key: `ride-cost-${sheet.trip_id}`,
      tone: "warn",
      icon: <Wallet size={16} />,
      title: "Vul in wat het rijden kostte",
      where: `${driven.title} · daarna kunnen je meerijders betalen`,
      go: () => navigate(routes.finance),
    });
  }

  // ── What I owe: one line per member, the same amount Afrekenen shows ──────
  for (const item of settleUp?.items ?? []) {
    if (item.direction !== "i_owe" || item.blocked_by_settlement) continue;
    items.push({
      key: `owe-${item.counterparty_id}-${item.currency}`,
      tone: "warn",
      icon: <Wallet size={16} />,
      title: `Betaal ${formatAmount(item.amount, item.currency)} aan ${item.counterparty}`,
      where: (rideCosts?.as_passenger ?? []).some((l) => !l.paid && l.driver === item.counterparty) ? "Alle uitgaven samen · ritkosten apart" : "Eén betaling voor alle uitgaven",
      go: () => navigate(routes.settleWith.view(item.counterparty_id)),
    });
  }

  // ── Restaurant rides and payments ─────────────────────────────────────────
  for (const action of computeAllActions({ rides, meals, users, expenses, myNames })) {
    if (action.kind === "restaurant_gap") {
      const { gap } = action;
      // Only what is yours to do: you have no car yourself, or yours still has a seat for somebody without one.
      const meWithout = gap.unassigned.some((n) => isOwnName(myNames, n));
      const myCar = rides.find((r) => r.id === gap.id)?.restaurant_drivers?.find((d) => isOwnName(myNames, d.name));
      const seats = myCar ? myCar.seats - myCar.passengers.length : 0;
      if (!meWithout && seats <= 0) continue;
      items.push({
        key: `restaurant-${gap.id}`,
        tone: "calm",
        icon: <UtensilsCrossed size={16} />,
        title: meWithout ? "Je hebt nog geen auto" : `${people(gap.unassigned.length)} nog geen auto`,
        where: `${meals.find((m) => m.id === gap.linkedMealId)?.meal_name ?? gap.location} · ${meWithout ? `vertrek ${formatTime(gap.departureTime)}` : `jij hebt nog ${seats} ${seats === 1 ? "plek" : "plekken"}`}`,
        go: () =>
          gap.linkedMealId
            ? navigate(routes.meal.view(gap.linkedMealId))
            : navigate(routes.currentTrip.tab("transport"), { state: { tab: "Restaurant" } }),
      });
    } else if (action.kind === "payment_due") {
      // Already in the per-member lines above; only listed per expense while those cannot be loaded.
      if (settleUp) continue;
      items.push({
        key: `pay-${action.share.id}`,
        tone: "warn",
        icon: <Wallet size={16} />,
        title: `Betaal ${formatAmount(action.share.amount)} aan ${action.expense.paid_by}`,
        where: `${action.expense.description} · Financiën`,
        go: () => navigate(routes.expense.view(action.expense.id)),
      });
    } else {
      // Something to confirm only once somebody says they paid.
      const n = action.shares.filter((s) => s.status === "claimed").length;
      if (n === 0) continue;
      items.push({
        key: `confirm-${action.expense.id}`,
        tone: "info",
        icon: <CheckCheck size={16} />,
        title: `Bevestig ${n} ${n === 1 ? "betaling" : "betalingen"}`,
        where: `${action.expense.description} · Financiën`,
        go: () => navigate(routes.expense.view(action.expense.id)),
      });
    }
  }

  // ── Settle-up payments waiting on me ──────────────────────────────────────
  for (const s of settleUp?.settlements ?? []) {
    if (s.status === "requested" && s.from_user_id === me?.id) {
      items.push({
        key: `settle-pay-${s.id}`,
        tone: "warn",
        icon: <Wallet size={16} />,
        title: `${s.to_user} vraagt ${formatAmount(s.amount, s.currency)}`,
        where: s.created_at ? `Sinds ${formatDate(s.created_at)}` : "Wacht op jou",
        go: () => navigate(routes.settlement.view(s.id)),
      });
    } else if (s.status === "claimed" && s.to_user_id === me?.id) {
      items.push({
        key: `settle-confirm-${s.id}`,
        tone: "info",
        icon: <CheckCheck size={16} />,
        title: `Bevestig ${formatAmount(s.amount, s.currency)} van ${s.from_user}`,
        where: `${s.from_user} zegt betaald te hebben`,
        go: () => navigate(routes.settlement.view(s.id)),
      });
    }
  }

  // A viewer can act on none of this.
  if (viewer) return null;

  // A button that shows one more line takes the room of that line.
  const collapsible = items.length > COLLAPSED_COUNT + 1;
  const shown = expanded || !collapsible ? items : items.slice(0, COLLAPSED_COUNT);
  const hidden = items.length - shown.length;

  return (
    <motion.section variants={listItem} className={`card-surface overflow-hidden ${className}`} aria-labelledby="for-you-title">
      <div className="flex items-center gap-2 px-4 pt-4 pb-2">
        <p id="for-you-title" className="section-label">Voor jou</p>
        {items.length > 0 && (
          <span className="pill pill-neutral tabular-nums">{items.length}</span>
        )}
      </div>

      {items.length === 0 ? (
        <p className="flex items-center gap-2 px-4 pb-4 text-sm text-ink-2">
          <CheckCircle2 size={16} className="text-ok" />
          {hasTrips ? "Alles is geregeld" : "Nog niets te doen: er staat geen evenement in de agenda."}
        </p>
      ) : (
        <ul className="px-2 pb-2">
          {shown.map((item) => (
            <li key={item.key}>
              <button
                type="button"
                onClick={item.go}
                className="flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-sunken active:bg-sunken transition-colors"
              >
                <span className={`h-8 w-8 ${TONE[item.tone]} ${item.tone === "info" || item.tone === "calm" ? "flex shrink-0 items-center justify-center rounded-lg" : ""}`}>
                  {item.icon}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold leading-snug text-ink">{item.title}</span>
                  <span className="block truncate text-[12px] text-ink-3">{item.where}</span>
                </span>
                <ChevronRight size={16} className="shrink-0 text-ink-3" />
              </button>
            </li>
          ))}
          {collapsible && (
            <li>
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="flex min-h-11 w-full items-center justify-center gap-1 rounded-lg py-2 text-xs font-semibold text-ink-3 hover:text-ink"
              >
                <ChevronDown size={14} className={expanded ? "rotate-180" : ""} />
                {expanded ? "Minder tonen" : `Nog ${hidden} tonen`}
              </button>
            </li>
          )}
        </ul>
      )}
    </motion.section>
  );
}
