import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Car, Users } from "lucide-react";
import { routes } from "../../config/routes";
import { useMeals } from "../../hooks/useMeals";
import { useMyNames } from "../../hooks/useUsers";
import { useCalendar } from "../../hooks/useCalendar";
import { parseEventDate, toDateKey } from "../../utils/date";
import { hasRideToJoin, planQuickRide } from "../../utils/quickRide";
import { buildTrip, tripIdOf, tripRides } from "../../utils/trips";
import { RideFormSheet } from "../transport/RideFormSheet";
import { JoinRideModal } from "../transport/JoinRideModal";
import { RestaurantQuickDriverModal } from "../transport/RestaurantQuickDriverModal";
import type { CalendarEvent, Meal, Ride } from "../../types";

interface QuickRideTilesProps {
  /** The nearest upcoming event. */
  event: CalendarEvent;
  /** A meal later that day still needing transport — only ever set for a
   * non-hotel event (see HubPage). When present, the evening tile switches
   * over to the shared Restaurant-direction ride for it instead of the
   * regular hotel/home leg, since that's the more immediately relevant ride. */
  restaurantMeal?: Meal;
  rides?: Ride[];
}

/** One of the two shortcuts: the icon beside a one-line label, so both are the same width and height whatever the
 * label says. Getting a lift is what most people want, so that one is the solid one. */
function QuickButton({ icon, title, onClick, soft = false }: { icon: React.ReactNode; title: string; onClick: () => void; soft?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={`${soft ? "btn-soft" : "btn-primary"} gap-2 px-2`}>
      {icon}
      {title}
    </button>
  );
}

/** Two hub shortcuts for getting to/from the event, in its card (on an event day under today's plan). The titles are fixed;
 * the one grey line above them says what both sheets will open on — which
 * direction and when (see `planQuickRide`), or "naar restaurant" in the
 * evening when there's a meal still needing a ride. */
export function QuickRideTiles({ event, restaurantMeal, rides = [] }: QuickRideTilesProps) {
  const navigate = useNavigate();
  const [offerOpen, setOfferOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [restaurantOfferOpen, setRestaurantOfferOpen] = useState(false);

  const { data: allEvents = [] } = useCalendar();
  const groupDays = (event.multi_day_id ? allEvents.filter((e) => e.multi_day_id === event.multi_day_id) : [event])
    .map((e) => parseEventDate(e.date))
    .filter((d): d is Date => d !== null);
  const plan = planQuickRide(groupDays, undefined, event.event_type === "concert");
  const direction = plan.direction;
  const toHotel = direction === "Outbound";
  const isRestaurantLeg = toHotel && !!restaurantMeal;

  // Away from the event goes to the hotel only on a day before the last; on the last day it is home.
  const lastKey = groupDays.length > 0 ? toDateKey(new Date(Math.max(...groupDays.map((d) => d.getTime())))) : null;
  const backToHotel = toHotel && event.is_hotel && lastKey !== null && plan.departure.slice(0, 10) < lastKey;
  const where = toHotel ? (backToHotel ? "Naar hotel" : "Naar huis") : "Naar evenement";
  const hint = isRestaurantLeg ? "Naar restaurant" : `${where} · ${plan.when}`;

  const existingRestaurantRide = isRestaurantLeg
    ? rides.find((r) => r.direction === "Restaurant" && r.linked_meal_id === restaurantMeal!.id)
    : undefined;

  // Without a car of somebody else "Instappen" only led to an empty list. Asking for a lift is in "Voor jou" and Vervoer.
  const { data: meals = [] } = useMeals();
  const { isMine } = useMyNames();
  const trip = buildTrip(allEvents, tripIdOf(event));
  const canJoin = isRestaurantLeg ? !!existingRestaurantRide : !!trip && hasRideToJoin(tripRides(rides, meals, trip), isMine);

  function handleOfferClick() {
    if (isRestaurantLeg) setRestaurantOfferOpen(true);
    else setOfferOpen(true);
  }

  function handleJoinClick() {
    if (!isRestaurantLeg) { setJoinOpen(true); return; }
    if (existingRestaurantRide) navigate(routes.ride.view(existingRestaurantRide.id));
  }

  return (
    <>
      {/* The heading of the two buttons, so it reads as theirs: "Naar hotel · nu". */}
      <p className="mb-2 text-[13px] font-semibold text-ink-2">{hint}</p>
      <div className={`grid gap-3 ${canJoin ? "grid-cols-2" : ""}`}>
        <QuickButton soft icon={<Car size={16} />} title="Rit aanbieden" onClick={handleOfferClick} />
        {canJoin && <QuickButton icon={<Users size={16} />} title="Instappen" onClick={handleJoinClick} />}
      </div>

      {isRestaurantLeg ? (
        <RestaurantQuickDriverModal
          open={restaurantOfferOpen}
          onClose={() => setRestaurantOfferOpen(false)}
          event={event}
          meal={restaurantMeal!}
          existingRide={existingRestaurantRide}
        />
      ) : (
        <>
          <RideFormSheet
            open={offerOpen}
            onClose={() => setOfferOpen(false)}
            event={event}
            initialDirection={direction}
            initialDeparture={plan.departure}
          />

          <JoinRideModal
            open={joinOpen}
            onClose={() => setJoinOpen(false)}
            event={event}
            initialDirection={direction}
            onOfferInstead={() => { setJoinOpen(false); setOfferOpen(true); }}
          />
        </>
      )}
    </>
  );
}
