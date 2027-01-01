import { Link } from "react-router-dom";
import { Banknote, CheckCircle2, Clock, MapPin, UserCheck, Users } from "lucide-react";
import { HeroActions, HeroButton } from "../common/HeroActions";
import { HeroPeople } from "../common/HeroPeople";
import { formatAmount, formatDateTime, titleCaseClass } from "../../utils/format";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useIsOnList } from "../../hooks/useIsOnList";
import { getRideStatus } from "../../utils/rides";
import { mealCategory } from "../../utils/mealCategory";
import type { CalendarEvent, Meal } from "../../types";

interface MealHeroProps {
  meal: Meal;
  linkedEvent?: CalendarEvent;
  onRsvpClick: () => void;
  onCancelClick: () => void;
  onOthersClick: () => void;
}

/** Flat ink hero for an activity: kicker, name in the display face, the facts, and the sign-up row. */
export function MealHero({ meal, linkedEvent, onRsvpClick, onCancelClick, onOthersClick }: MealHeroProps) {
  const viewer = useIsViewer();
  const participants = meal.participants ?? [];
  const onList = useIsOnList(participants);
  const category = mealCategory(meal);
  // Long over: who was there can still be put right with "Voor iemand anders".
  const over = getRideStatus(meal.time).minutesUntil < -12 * 60;

  return (
    <section className="overflow-hidden rounded-hero border-2 border-outline bg-hero text-hero-ink">
      <div className="px-5 py-5 sm:px-7 sm:py-6">
        {/* One kicker line: what kind of activity, and of which trip. */}
        <p className="mb-2 text-xs font-medium text-hero-ink/75">
          {category.name}
          {linkedEvent && (
            <>
              {" · "}
              <Link to={routes.event.view(linkedEvent.id)} className="hit-area underline decoration-hero-ink/40 underline-offset-2 hover:decoration-hero-ink">
                {linkedEvent.event_name}
              </Link>
            </>
          )}
        </p>

        <h1 className={`line-clamp-3 break-words font-display text-[30px] font-extrabold ${titleCaseClass(meal.meal_name)} leading-[0.95] tracking-[0.005em] text-hero-ink sm:line-clamp-none sm:text-[42px]`}>
          {meal.meal_name}
        </h1>

        {meal.description && (
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-hero-ink/75">{meal.description}</p>
        )}

        {/* The facts, as lines: when, where, what it costs. */}
        <ul className="mt-4 space-y-1.5 text-sm text-hero-ink">
          <li className="flex items-start gap-2">
            <Clock size={14} className="mt-[3px] shrink-0 text-hero-ink/70" />
            <span>{formatDateTime(meal.time)}</span>
          </li>
          {meal.location && (
            <li className="flex items-start gap-2">
              <MapPin size={14} className="mt-[3px] shrink-0 text-hero-ink/70" />
              <span className="min-w-0 break-words">{meal.location}</span>
            </li>
          )}
          {category.has_cost && meal.cost > 0 && (
            <li className="flex items-start gap-2">
              <Banknote size={14} className="mt-[3px] shrink-0 text-hero-ink/70" />
              <span className="tabular-nums">{formatAmount(meal.cost)} p.p.</span>
            </li>
          )}
        </ul>

        {/* Who is coming and the sign-up: only for kinds of activity people sign up for (not the group photo).
            First whether you are going, in words: "Aanmelden" (one tap, yourself) until you are on the list, then "Je gaat
            mee" with "Afmelden" beside it. "Voor iemand anders" opens the name picker (members may act for anyone). */}
        {category.has_signup && !viewer && onList !== null && (onList || !over) && (
          <div className="mt-5">
            {onList ? (
              <div className="flex min-h-12 items-center justify-between gap-3 rounded-xl bg-hero-ink/10 py-1.5 pl-3.5 pr-1.5">
                <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-hero-ink"><CheckCircle2 size={18} className="shrink-0" /> Je gaat mee</span>
                <HeroButton quiet onClick={onCancelClick}>Afmelden</HeroButton>
              </div>
            ) : (
              <button type="button" onClick={onRsvpClick} className="btn-primary w-full px-4 focus-visible:ring-hero-ink focus-visible:ring-offset-hero sm:w-auto">
                <UserCheck size={16} /> Aanmelden
              </button>
            )}
          </div>
        )}
        {category.has_signup && (participants.length > 0 || !viewer) && (
          <HeroPeople names={participants} singular="mee" plural="mee">
            {!viewer && (
              <HeroActions>
                <HeroButton quiet onClick={onOthersClick}>
                  <Users size={14} /> Voor iemand anders
                </HeroButton>
              </HeroActions>
            )}
          </HeroPeople>
        )}
      </div>
    </section>
  );
}
