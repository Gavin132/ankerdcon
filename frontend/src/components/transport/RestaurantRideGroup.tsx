import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "../common/Button";
import { Collapse } from "../common/Collapse";
import { SomeoneElseSheet } from "../common/SomeoneElseSheet";
import { UserAvatar } from "../common/UserAvatar";
import { SheetRow, SheetRows } from "../trip/SheetRow";
import { RestaurantQuickDriverModal } from "./RestaurantQuickDriverModal";
import { useMeals } from "../../hooks/useMeals";
import { useCalendar } from "../../hooks/useCalendar";
import { useCurrentUser, useUsers } from "../../hooks/useUsers";
import { useRestaurantCars } from "../../hooks/useRestaurantCars";
import { whoText } from "../../utils/signup";
import { formatTime, listNames } from "../../utils/format";
import { getRideStatus } from "../../utils/rides";
import { restaurantCarGaps } from "../../utils/restaurantCars";
import { routes } from "../../config/routes";
import { useIsViewer } from "../../hooks/useIsViewer";
import type { Meal, Ride, RestaurantDriver } from "../../types";

/** The time in front of an activity, as wide as that of a ride. */
const Time = ({ at }: { at: string }) => <span className="w-[50px] shrink-0 font-display text-[23px] font-extrabold leading-none tabular-nums text-ink">{formatTime(at)}</span>;

interface CarRowProps {
  driver: RestaurantDriver;
  canAct: boolean;
  /** Everyone who could step into this car. */
  userNames: string[];
  mine: boolean;
  cars: ReturnType<typeof useRestaurantCars>;
}

/** One car to an activity: getting in or out beside it, and a tap on it to do that for somebody else. */
function CarRow({ driver, canAct, userNames, mine, cars }: CarRowProps) {
  const viewer = useIsViewer();
  const [othersOpen, setOthersOpen] = useState(false);

  const spotsLeft = Math.max(0, driver.seats - driver.passengers.length);
  const isFull = spotsLeft === 0;
  const available = userNames.filter((n) => n !== driver.name && !driver.passengers.includes(n));
  const inThisCar = cars.seatedIn === driver.name;
  const canJoinSelf = cars.canActSelf && !cars.drivingName && !inThisCar && !isFull;
  // The driver takes one of their own seats, but does not ride along with themselves.
  const riders = driver.passengers.filter((n) => n !== driver.name);
  const act = canAct && !viewer;

  return (
    <>
      <SheetRow
        mine={mine}
        lead={<UserAvatar name={driver.name} className="h-9 w-9 text-xs" />}
        title={driver.name}
        sub={`${riders.length > 0 ? `met ${listNames(riders)}` : "nog niemand mee"} · ${isFull ? "vol" : `${spotsLeft} vrij`}`}
        onClick={act && (!isFull || driver.passengers.length > 0) ? () => setOthersOpen(true) : undefined}
        action={
          act && canJoinSelf ? <Button size="sm" loading={cars.isPending} onClick={() => cars.joinSelf(driver.name)}>Instappen</Button>
            : act && inThisCar ? <Button size="sm" variant="soft" loading={cars.isPending} onClick={() => cars.leaveSelf(driver.name)}>Uitstappen</Button>
            : undefined
        }
      />

      <SomeoneElseSheet
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        title="Voor iemand anders"
        subtitle={`Auto van ${driver.name}`}
        pending={cars.isPending}
        add={isFull ? undefined : {
          title: "Instappen",
          options: available,
          max: spotsLeft,
          run: (n) => cars.join(driver.name, n),
          label: (n) => (n.length === 1 ? `${n[0]} stapt in` : `${n.length} personen stappen in`),
        }}
        remove={{ title: "Uitstappen", options: driver.passengers, run: cars.unassign, label: (n) => `${whoText(n)} uitstappen` }}
      />
    </>
  );
}

/** An activity with its cars, in the Vervoer sheet: one row that says whether somebody still has no car, and the cars in it. */
export function RestaurantRideGroup({ ride, userNames }: { ride: Ride; userNames: string[] }) {
  const viewer = useIsViewer();
  const [driverOpen, setDriverOpen] = useState(false);
  const { data: meals = [] } = useMeals();
  const { data: events = [] } = useCalendar();
  const { data: me } = useCurrentUser();
  const { data: users = [] } = useUsers();

  const linkedMeal = ride.linked_meal_id ? meals.find((m) => m.id === ride.linked_meal_id) : undefined;
  const linkedEvent = linkedMeal?.linked_event_id ? events.find((e) => e.id === linkedMeal.linked_event_id) : undefined;
  const cars = useRestaurantCars(ride, linkedMeal);

  const { status } = getRideStatus(ride.departure_time);
  const canAct = status !== "past" && status !== "recent";

  const drivers = ride.restaurant_drivers ?? [];
  // People, not names: the same worked out for the Hub and the ride page (`restaurantCarGaps`).
  const { unassigned } = restaurantCarGaps(cars.attendees, drivers, users);
  const canOfferRide = canAct && !viewer && !!linkedMeal && !!linkedEvent;

  const resolve = (stored: string) =>
    users.find((u) => u.name === stored || u.discord_username === stored || u.aliases?.includes(stored))?.name ?? stored;
  const isMine = (d: RestaurantDriver) =>
    !!me && (resolve(d.name) === me.name || d.passengers.some((p) => resolve(p) === me.name));

  const mineHere = drivers.some(isMine);
  const [open, setOpen] = useState(false);
  const link = linkedMeal ? routes.meal.view(linkedMeal.id) : routes.ride.view(ride.id);

  return (
    <>
      <SheetRow
        lead={<Time at={ride.departure_time} />}
        title={linkedMeal?.meal_name ?? "Activiteit"}
        sub={drivers.length > 0 ? `${listNames(drivers.map((d) => d.name))} ${drivers.length === 1 ? "rijdt" : "rijden"}` : "Nog geen auto's"}
        right={!canAct ? undefined : unassigned.length > 0 ? <span className="font-semibold text-warn">{unassigned.length} zonder auto</span> : mineHere ? "Je rijdt mee" : undefined}
        expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Collapse open={open}>
          <div className="space-y-3 px-5 pb-5">
            {drivers.length > 0 && (
              <SheetRows label="Auto's">
                {drivers.map((d) => <CarRow key={d.name} driver={d} canAct={canAct} userNames={userNames} mine={isMine(d)} cars={cars} />)}
              </SheetRows>
            )}
            <div className="flex gap-2">
              {canOfferRide && <button type="button" onClick={() => setDriverOpen(true)} className="btn-soft grow whitespace-nowrap !px-3">Ik kan rijden</button>}
              <Link to={link} className="btn-soft grow whitespace-nowrap !px-3">Naar de activiteit</Link>
            </div>
          </div>
        </Collapse>
      </SheetRow>

      {linkedMeal && linkedEvent && (
        <RestaurantQuickDriverModal open={driverOpen} onClose={() => setDriverOpen(false)} event={linkedEvent} meal={linkedMeal} existingRide={ride} />
      )}
    </>
  );
}

/**
 * An activity that needs transport but has no ride yet. "Ik rijd" creates the shared ride and registers you as its first
 * car (see RestaurantQuickDriverModal).
 */
export function RestaurantMealPrompt({ meal }: { meal: Meal }) {
  const viewer = useIsViewer();
  const [open, setOpen] = useState(false);
  const { data: events = [] } = useCalendar();
  const event = meal.linked_event_id ? events.find((e) => e.id === meal.linked_event_id) : undefined;
  if (!event) return null;

  return (
    <>
      <SheetRow
        lead={<Time at={meal.time} />}
        title={meal.meal_name}
        sub={<span className="text-warn">Nog geen auto's</span>}
        action={viewer ? undefined : <Button size="sm" onClick={() => setOpen(true)}>Ik rijd</Button>}
      />
      <RestaurantQuickDriverModal open={open} onClose={() => setOpen(false)} event={event} meal={meal} />
    </>
  );
}
