import { useEffect, useState } from "react";
import { useForm, Controller, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { LocationSearchInput } from "../common/LocationSearchInput";
import { Button } from "../common/Button";
import { ClosedRow } from "../trip/ClosedRow";
import { DayChips } from "../trip/DayChips";
import { SheetRows } from "../trip/SheetRow";
import { NamePicker } from "../common/NamePicker";
import { SeatPicker } from "../common/SeatPicker";
import { Segmented } from "../common/Segmented";
import { useCreateRide, useRides } from "../../hooks/useRides";
import { useUsualSeats } from "../../hooks/useUsualSeats";
import { rememberSeats } from "../../utils/carSeats";
import { useUsers, useCurrentUser } from "../../hooks/useUsers";
import { useCalendar } from "../../hooks/useCalendar";
import { useMeals } from "../../hooks/useMeals";
import { errorText } from "../../utils/errorText";
import { toast } from "../../store/toast.store";
import { isAfterMidnight, toDateKey, todayKey, parseEventDate, splitDateTime } from "../../utils/date";
import { getNow } from "../../store/time.store";
import { tripRides, type Trip } from "../../utils/trips";
import { dayOfDirection, directionOfDay } from "../../utils/transportView";
import { defaultRideEnds } from "../../utils/rideLocations";
import type { Direction, Ride } from "../../types";

const createSchema = z
  .object({
    direction: z.enum(["Inbound", "Outbound", "Restaurant"]),
    driver: z.string().optional(),
    linked_event_id: z.string().optional(),
    linked_meal_id: z.string().optional(),
    ride_time: z.string().optional(),
    departure_time: z.string().optional(),
    start_location: z.string().min(1, "Vul in waar je vertrekt."),
    end_location: z.string().optional(),
    total_seats: z.coerce.number().min(1).max(99),
    parking_info: z.string().optional(),
    car_available: z.boolean().optional(),
    action_required: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.driver?.trim()) {
      ctx.addIssue({ path: ["driver"], code: z.ZodIssueCode.custom, message: "Kies wie er rijdt." });
    }
    if (data.direction === "Restaurant") {
      if (!data.departure_time) {
        ctx.addIssue({ path: ["departure_time"], code: z.ZodIssueCode.custom, message: "Kies een dag en een tijd." });
      }
    } else {
      if (!data.linked_event_id) {
        ctx.addIssue({ path: ["linked_event_id"], code: z.ZodIssueCode.custom, message: "Kies bij welke dag deze rit hoort." });
      }
      if (!data.ride_time) {
        ctx.addIssue({ path: ["ride_time"], code: z.ZodIssueCode.custom, message: "Vul de tijd in." });
      }
    }
  });

type CreateForm = z.infer<typeof createSchema>;

const SL = "field-label";

const departureOf = (r: Ride) => new Date(r.departure_time.replace(" ", "T")).getTime();

/**
 * The one "offer a ride" form, for the Vervoer sheet and the Hub's "Rit aanbieden". It hands back the parts of a
 * sheet (title, subtitle, body, footer) so each can put them in its own; `open()` fills it in first.
 */
export function useRideForm(trip: Trip, onSaved: (direction: Direction, dayId: string | undefined) => void) {
  /** The question that is open; the rest shows its answer. */
  const [row, setRow] = useState<string | null>(null);
  const toggleRow = (key: string) => setRow((now) => (now === key ? null : key));
  const { data: allRides } = useRides();
  const { data: users } = useUsers();
  const { data: currentUser } = useCurrentUser();
  const { data: events = [] } = useCalendar();
  const { data: meals = [] } = useMeals();
  const userNames = (users ?? []).map((u) => u.name);
  /** One form of a name, so someone on a ride under a former name isn't counted twice. */
  const canonicalName = (name: string) =>
    ((users ?? []).find((u) => u.name === name || u.discord_username === name || u.aliases?.includes(name))?.name ?? name).toLowerCase();
  const createMutation = useCreateRide();
  const usualSeats = useUsualSeats();

  const tripAllRides = tripRides(allRides ?? [], meals, trip);
  const tripMealOptions = meals.filter((m) => m.linked_event_id && trip.eventIds.includes(m.linked_event_id));

  // A new ride goes to a day of this trip that is still to come.
  const todayStr = todayKey();
  const upcomingTripDays = trip.days
    .filter((d) => {
      const date = parseEventDate(d.ev.date);
      return !!date && toDateKey(date) >= todayStr;
    })
    .map((d) => d.ev);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<CreateForm>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      direction: "Inbound",
      total_seats: usualSeats(),
    },
  });

  const formDirection = watch("direction");
  const restaurant = formDirection === "Restaurant";
  const driverName = watch("driver") ?? "";

  useEffect(() => {
    if (formDirection === "Restaurant") {
      setValue("total_seats", 99);
      setValue("action_required", true);
    }
  }, [formDirection, setValue]);

  function open(direction: Direction = "Inbound", dayId?: string, driver = currentUser?.name ?? "", time = "") {
    const defaultDay = upcomingTripDays.find((d) => d.id === dayId) ?? upcomingTripDays[0];
    // The meal a new restaurant ride links to by default — whichever of this
    // day's etentjes comes first; falls back to the trip's next one if this
    // day doesn't have one of its own yet.
    const dayMeals = tripMealOptions
      .filter((m) => m.linked_event_id === defaultDay?.id)
      .sort((a, b) => a.time.localeCompare(b.time));
    const defaultMeal = dayMeals[0] ?? tripMealOptions[0];
    // The hotel is the other end of a ride on the days the member sleeps there.
    const ends = defaultRideEnds({
      direction,
      dayIndex: trip.days.findIndex((d) => d.ev.id === defaultDay?.id),
      dayCount: trip.days.length,
      venue: defaultDay?.location ?? "",
      hotel: trip.days.find((d) => d.ev.hotel_location)?.ev.hotel_location ?? "",
      isHotel: trip.isHotel,
      hasCon: defaultDay?.has_con !== false,
    });
    // Going back, the ride ends where this driver's ride there started (they can still change it).
    const cameFrom =
      direction === "Outbound"
        ? tripAllRides
            .filter((r) => r.direction === "Inbound" && !!r.start_location && canonicalName(r.driver) === canonicalName(driver))
            .sort((a, b) => departureOf(a) - departureOf(b))[0]?.start_location
        : undefined;
    reset({
      direction,
      total_seats: usualSeats(),
      driver,
      linked_event_id: direction === "Restaurant" ? undefined : defaultDay?.id,
      linked_meal_id: direction === "Restaurant" ? defaultMeal?.id : undefined,
      start_location: ends.start,
      ride_time: direction === "Restaurant" ? undefined : time,
      end_location: direction === "Restaurant" ? defaultMeal?.location ?? "" : cameFrom || ends.end,
      parking_info: defaultDay?.parking_info ?? "",
      departure_time: direction === "Restaurant"
        ? `${toDateKey(parseEventDate(defaultDay?.date ?? "") ?? getNow())}T${defaultMeal ? splitDateTime(defaultMeal.time)[1] : "18:00"}`
        : undefined,
    });
    setRow(driver ? null : "driver");
  }

  async function onCreate(values: CreateForm) {
    const departureTime = (() => {
      if (values.direction === "Restaurant") return values.departure_time!;
      const linkedEvent = events.find((e) => e.id === values.linked_event_id);
      const eventDate = linkedEvent ? parseEventDate(linkedEvent.date) : null;
      if (!eventDate) return `T${values.ride_time}`;
      if (values.direction === "Outbound" && isAfterMidnight(values.ride_time ?? "")) eventDate.setDate(eventDate.getDate() + 1);
      return `${toDateKey(eventDate)}T${values.ride_time}`;
    })();
    if (new Date(departureTime).getTime() < getNow().getTime()) {
      toast("error", "Die tijd is al geweest. Kies een latere tijd.");
      return;
    }
    try {
      await createMutation.mutateAsync({
        direction: values.direction as Direction,
        vehicle_type: "Car",
        driver: values.driver ?? "",
        departure_time: departureTime,
        start_location: values.start_location,
        end_location: values.end_location || undefined,
        total_seats: values.total_seats,
        parking_info: values.parking_info ?? "",
        car_available: values.car_available ?? false,
        action_required: values.action_required ?? false,
        linked_event_id: values.linked_event_id || undefined,
        linked_meal_id: values.linked_meal_id || undefined,
      });
      if (values.driver === currentUser?.name && values.direction !== "Restaurant") rememberSeats(values.total_seats);
      // Back on the list, looking at the ride that was just added.
      reset();
      toast("success", "Rit toegevoegd aan het schema!");
      onSaved(values.direction as Direction, values.linked_event_id);
    } catch (e) {
      toast("error", errorText(e, "Kon de rit niet toevoegen. Probeer opnieuw."));
    }
  }

  /** Another direction or day: the two ends follow, the driver, seats and time stay. */
  function switchTo(next: Direction, dayId: string | undefined) {
    const seats = Number(watch("total_seats")) || usualSeats();
    const time = watch("ride_time") ?? "";
    open(next, dayId, watch("driver") ?? "", time);
    setValue("total_seats", seats);
  }

  /** What is wrong may be in a closed row: open it. */
  const openWrong = (wrong: FieldErrors<CreateForm>) => { if (wrong.driver) setRow("driver"); };
  const forOther = !!driverName && driverName !== currentUser?.name;

  return {
    open,
    seats: Number(watch("total_seats")) || usualSeats(),
    setSeats: (n: number) => setValue("total_seats", n),
    restaurant,
    title: restaurant ? "Route toevoegen" : "Rit aanbieden",
    footer: (
      <Button type="submit" form="create-ride-form" loading={isSubmitting} className="w-full">
        {restaurant ? "Route opslaan" : "Rit aanbieden"}
      </Button>
    ),
    body: (
      <form id="create-ride-form" onSubmit={handleSubmit(onCreate, openWrong)}>
        <div className="space-y-4">
          {!restaurant && (
            <Segmented
              label="Richting"
              fill
              options={[{ value: "Inbound", label: "Heen" }, { value: "Outbound", label: "Terug" }]}
              value={formDirection as "Inbound" | "Outbound"}
              onChange={(d) => {
                const day = watch("linked_event_id");
                switchTo(d as Direction, day && dayOfDirection(trip, day, d as Direction));
              }}
            />
          )}
          {/* Which day, when there is more than one still to come. */}
          {!restaurant && upcomingTripDays.length > 1 && (
            <DayChips
              days={trip.days.filter((d) => upcomingTripDays.some((u) => u.id === d.ev.id))}
              value={watch("linked_event_id") ?? upcomingTripDays[0].id}
              onChange={(id) => id && switchTo(directionOfDay(trip, id, formDirection as Direction), id)}
            />
          )}
          <div>
            <label className={SL}>Vanaf</label>
            <Controller
              name="start_location"
              control={control}
              render={({ field }) => (
                <LocationSearchInput
                  value={field.value ?? ""}
                  onChange={field.onChange}
                  inputClassName={`input-field ${errors.start_location ? "input-invalid" : ""}`}
                  placeholder="Zoek plek"
                />
              )}
            />
            {errors.start_location && <p className="field-error mt-1">{errors.start_location.message}</p>}
          </div>
          <div>
            <label className={SL}>{restaurant ? "Vertrektijd" : "Hoe laat"}</label>
            {restaurant ? (
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  className={`input-field ${errors.departure_time ? "input-invalid" : ""}`}
                  value={splitDateTime(watch("departure_time") ?? "")[0]}
                  onChange={(e) => {
                    const time = splitDateTime(watch("departure_time") ?? "")[1] || "09:00";
                    setValue("departure_time", `${e.target.value}T${time}`, { shouldValidate: true });
                  }}
                />
                <input
                  type="time"
                  className={`input-field ${errors.departure_time ? "input-invalid" : ""}`}
                  value={splitDateTime(watch("departure_time") ?? "")[1]}
                  onChange={(e) => {
                    const date = splitDateTime(watch("departure_time") ?? "")[0];
                    setValue("departure_time", `${date}T${e.target.value}`, { shouldValidate: true });
                  }}
                />
              </div>
            ) : (
              <input type="time" className={`input-field ${errors.ride_time ? "input-invalid" : ""}`} {...register("ride_time")} />
            )}
            {!restaurant && formDirection === "Outbound" && isAfterMidnight(watch("ride_time") ?? "") && (
              <p className="field-hint">Na middernacht: dat is de nacht ná deze dag.</p>
            )}
            {(errors.ride_time || errors.departure_time) && (
              <p className="field-error mt-1">{(errors.ride_time ?? errors.departure_time)?.message}</p>
            )}
          </div>
          {errors.linked_event_id && <p className="field-error">{errors.linked_event_id.message}</p>}
        </div>

        <SheetRows className="mt-5" label="Gegevens">
          <ClosedRow label={restaurant ? "Organisator" : "Wie rijdt"} answer={driverName === currentUser?.name ? "Jij" : driverName} emptyLabel="Kiezen" open={row === "driver"} onToggle={() => toggleRow("driver")}>
            <NamePicker
              options={userNames}
              value={driverName}
              onChange={(v) => {
                setValue("driver", v, { shouldValidate: true });
                if (v) setRow(null);
              }}
              placeholder="Zoek naam…"
              invalid={!!errors.driver}
            />
            {errors.driver && <p className="field-error">{errors.driver.message}</p>}
          </ClosedRow>
          {!restaurant && (
            <ClosedRow label="Plekken in de auto" answer={Number(watch("total_seats")) || 5} open={row === "seats"} onToggle={() => toggleRow("seats")}>
              <SeatPicker
                label={forOther ? "Hoeveel plekken heeft de auto?" : "Hoeveel plekken heeft je auto?"}
                forOther={forOther}
                value={Number(watch("total_seats")) || 5}
                onChange={(n) => setValue("total_seats", n)}
              />
            </ClosedRow>
          )}
          <ClosedRow label="Naar" answer={watch("end_location")?.split(",")[0]} open={row === "to"} onToggle={() => toggleRow("to")}>
            <Controller
              name="end_location"
              control={control}
              render={({ field }) => (
                <LocationSearchInput value={field.value ?? ""} onChange={field.onChange} inputClassName="input-field" placeholder="Zoek bestemming…" />
              )}
            />
          </ClosedRow>
          {!restaurant && (
            <ClosedRow label="Parkeren" answer={watch("parking_info")} open={row === "parking"} onToggle={() => toggleRow("parking")}>
              <textarea
                rows={3}
                aria-label="Parkeerinfo"
                className="input-field resize-none"
                placeholder="Bijv. P2 niveau 1, vak A4. Druk op de groene knop bij de slagboom."
                maxLength={500} {...register("parking_info")}
              />
            </ClosedRow>
          )}
        </SheetRows>
        {restaurant && (
          <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-ink">
            <input type="checkbox" className="cb" {...register("action_required")} />
            Iedereen moet laten weten of ze meerijden
          </label>
        )}
      </form>
    ),
  };
}
