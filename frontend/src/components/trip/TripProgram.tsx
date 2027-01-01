import { useState } from "react";
import { Link } from "react-router-dom";
import { Car, Plus, Utensils } from "lucide-react";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useRouteAction } from "../../hooks/useRouteAction";
import { useUsers } from "../../hooks/useUsers";
import { todayKey } from "../../utils/date";
import { mealCategory } from "../../utils/mealCategory";
import { dayShort } from "../../utils/multiDay";
import { groupPeople, isOwnName } from "../../utils/people";
import { rideHow } from "../../utils/transportView";
import { tripProgram, type ProgramItem } from "../../utils/tripProgram";
import { tripGaps, type Trip, type TripPhase } from "../../utils/trips";
import type { TodayPlan } from "../../utils/today";
import type { Meal, Ride } from "../../types";
import { MissingPeopleSheet } from "./MissingPeopleSheet";
import { clock, PLAN_ROW, PlanRowBody } from "./PlanRow";
import { TripMealSheet } from "./TripMealSheet";

const dayMonth = new Intl.DateTimeFormat("nl-NL", { day: "numeric", month: "short" });

/** The event by the clock: your rides and everything that is planned, per day. Anybody can add an activity to it. */
export function TripProgram({ trip, active, phase, rides, meals, myNames, today }: {
  trip: Trip;
  /** The slide in view: only that one answers the search's "Activiteit toevoegen". */
  active: boolean;
  phase: TripPhase;
  rides: Ride[];
  meals: Meal[];
  myNames: string[];
  today?: TodayPlan;
}) {
  const viewer = useIsViewer();
  const { data: users = [] } = useUsers();
  const [addOpen, setAddOpen] = useState(false);
  const [missingOpen, setMissingOpen] = useState(false);
  useRouteAction("addMeal", () => {
    if (phase !== "past") setAddOpen(true);
  }, active);

  const days = tripProgram(trip, { rides, meals, myNames, today });
  const isMine = (name: string) => isOwnName(myNames, name);
  const going = trip.participants.some(isMine);
  const canAdd = phase !== "past" && !viewer;
  const notEating = phase === "upcoming" ? tripGaps(trip, [], meals, users).food : [];
  if (days.length === 0 && !canAdd) return null;

  function row(item: ProgramItem) {
    if (item.kind === "ride") {
      const r = item.ride;
      const open = r.time_known === false;
      return (
        <Link to={routes.ride.view(r.id)} className={PLAN_ROW}>
          <PlanRowBody
            lead={(!open && clock(r.departure_time)) || <Car size={20} />}
            title={`${r.direction === "Inbound" ? "Heen" : "Terug"}: ${rideHow(r, isMine)}`}
            sub={[open ? "Tijd volgt" : null, r.start_location ? `Vanaf ${r.start_location}` : null].filter(Boolean).join(" · ") || undefined}
          />
        </Link>
      );
    }
    const m = item.meal;
    const mee = m.participants.some(isMine);
    const signup = mealCategory(m).has_signup
      ? `${groupPeople(m.participants, users).length} mee${mee ? ", jij ook" : going && phase !== "past" ? ", jij nog niet" : ""}`
      : null;
    return (
      <Link to={routes.meal.view(m.id)} className={PLAN_ROW}>
        <PlanRowBody lead={clock(m.time) || <Utensils size={20} />} title={m.meal_name} sub={[signup, m.location].filter(Boolean).join(" · ") || undefined} />
      </Link>
    );
  }

  return (
    <section aria-label="Programma">
      <div className="mb-2 flex min-h-9 items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-ink">Programma</h2>
        {canAdd && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            title="Activiteit toevoegen"
            aria-label="Activiteit toevoegen"
            className="icon-btn bg-brand text-brand-on hover:bg-brand hover:text-brand-on hover:opacity-90"
          >
            <Plus size={16} />
          </button>
        )}
      </div>
      <div className="card-surface overflow-hidden">
        {days.length === 0 && <p className="px-4 py-3.5 text-[13.5px] text-ink-2">{phase === "live" ? "Er staat niets meer gepland." : "Nog niets gepland."}</p>}
        {days.map((day) => (
          <div key={day.key} className="border-b border-line last:border-0">
            <h3 className="px-4 pt-3 text-[13px] font-semibold text-ink-2">
              {day.key === todayKey() ? (today ? "Ook vandaag" : "Vandaag") : `${dayShort(day.date)} ${dayMonth.format(day.date)}`}
            </h3>
            {day.items.map((item) => <div key={item.id}>{row(item)}</div>)}
          </div>
        ))}
        {notEating.length > 0 && (
          <button type="button" onClick={() => setMissingOpen(true)} className="min-h-11 w-full border-t border-line px-4 py-2.5 text-left text-[13px] text-ink-2 hover:bg-sunken">
            {notEating.length === 1 ? "1 persoon eet" : `${notEating.length} mensen eten`} nog nergens mee
          </button>
        )}
      </div>

      <TripMealSheet open={addOpen} onClose={() => setAddOpen(false)} trip={trip} />
      <MissingPeopleSheet
        open={missingOpen}
        onClose={() => setMissingOpen(false)}
        trip={trip}
        title="Eet nergens mee"
        intro="Meld ze aan bij een activiteit (tik erop, dan Voor iemand anders), of plan er een."
        footer={!viewer && <button type="button" onClick={() => { setMissingOpen(false); setAddOpen(true); }} className="btn-primary w-full px-4"><Plus size={16} /> Activiteit toevoegen</button>}
        people={notEating.map((name) => ({ name }))}
      />
    </section>
  );
}
