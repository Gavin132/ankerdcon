import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { CalendarClock, ChevronRight, Utensils } from "lucide-react";
import { routes } from "../../config/routes";
import { getNow } from "../../store/time.store";
import { todayKey } from "../../utils/date";
import { isMealItem, mealCategory } from "../../utils/mealCategory";
import { formatTime } from "../../utils/format";
import { listItem } from "../../utils/motion";
import { groupPeople } from "../../utils/people";
import { useUsers } from "../../hooks/useUsers";
import type { Meal } from "../../types";

/** How long after its start a meal stays on the hub. */
const LINGER_MS = 3 * 60 * 60 * 1000;

interface MealTodayCardProps {
  meals: Meal[];
  /** Every name the signed-in user can appear under in `participants`. */
  myNames: string[];
  className?: string;
  /** The ones you are on are already in the Hub's "Vandaag" block: show only the others. */
  skipMine?: boolean;
}

/**
 * Hub shortcut for a day with a mealplan: one card per meal that's today, straight
 * to its page, with whether you're on the list. Sits above the quick-ride cards.
 */
export function MealTodayCard({ meals, myNames, className = "", skipMine = false }: MealTodayCardProps) {
  const { data: users = [] } = useUsers();
  const now = getNow().getTime();
  const today = todayKey();
  const todays = meals
    .filter((m) => m.time.slice(0, 10) === today)
    .filter((m) => !skipMine || !(m.participants ?? []).some((p) => myNames.includes(p)))
    .filter((m) => {
      const start = new Date(m.time.replace(" ", "T")).getTime();
      return isNaN(start) || now - start < LINGER_MS;
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  if (todays.length === 0) return null;

  return (
    // Its own animated wrapper (rather than the hub's) so a day without a meal leaves no empty gap.
    <motion.div variants={listItem} className={`space-y-2 ${className}`}>
      {todays.map((meal) => {
        const eating = (meal.participants ?? []).some((p) => myNames.includes(p));
        const count = groupPeople(meal.participants ?? [], users).length;
        // An escape room is not dinner: only meals are worded as eating.
        const food = isMealItem(meal);
        const Icon = food ? Utensils : CalendarClock;
        const signup = mealCategory(meal).has_signup;
        return (
          <Link key={meal.id} to={routes.meal.view(meal.id)} className="card-surface-hover flex min-h-11 items-center gap-3 p-3.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sunken text-ink">
              <Icon size={16} />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[12px] text-ink-3">
                {food ? "Vandaag eten" : "Vandaag"} · {formatTime(meal.time)}
              </span>
              <span className="mt-0.5 block truncate text-[14px] font-semibold text-ink">{meal.meal_name}</span>
              {meal.location && <span className="block truncate text-[12px] text-ink-2">{meal.location}</span>}
            </span>
            {signup && (
              <span className={`pill shrink-0 ${eating ? "pill-ok" : "pill-warn"}`}>
                {eating
                  ? food ? "Je eet mee" : "Je doet mee"
                  : count > 0 ? `${count} ${food ? "eten" : "doen"} mee` : "Nog niemand"}
              </span>
            )}
            <ChevronRight size={16} className="shrink-0 text-ink-3" />
          </Link>
        );
      })}
    </motion.div>
  );
}
