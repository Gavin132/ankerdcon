import { errorText } from "../../utils/errorText";
import { isTimeOpen } from "../../utils/rides";
import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Car, Utensils } from "lucide-react";
import { LocationSearchInput } from "../../components/common/LocationSearchInput";
import { countOf, formatDayShort, formatTime } from "../../utils/format";
import {
  useAdminRides,
  useAdminUsers,
  useAdminCreateRide,
  useAdminUpdateRide,
  useAdminDeleteRide,
  useAdminRemovePassenger,
  useAdminBulkDeleteRides,
} from "../../hooks/useAdmin";
import { RemoveCarSheet } from "../../components/ride/RemoveCarSheet";
import { needsRehoming } from "../../utils/rehome";
import { useCalendar } from "../../hooks/useCalendar";
import { useMeals } from "../../hooks/useMeals";
import { dayOfTime, defaultTripDayId, tripRides, type Trip } from "../../utils/trips";
import { parseEventDate, toDateKey, todayKey } from "../../utils/date";
import { findUser, groupPeople } from "../../utils/people";
import { listNames } from "../../utils/format";
import { UserAvatar } from "../../components/common/UserAvatar";
import { AdminDrawer } from "./AdminDrawer";
import { NamePicker } from "../../components/common/NamePicker";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { SeatPicker } from "../../components/common/SeatPicker";
import { toast } from "../../store/toast.store";
import type { Ride } from "../../types";
import { F, FS, L, SECTION } from "./styles";
import { DIRECTION_LABEL, VEHICLE_LABEL } from "./constants";
import { AdminFilter, AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { ToggleRow } from "../../components/common/ToggleRow";
import { OptionalMark } from "../../components/common/OptionalMark";
import { CarCallSheet } from "./components/CarCallSheet";
import { DrawerFooter } from "./components/DrawerFooter";
import { ParticipantList } from "./components/ParticipantList";

const DIRECTIONS = ["Inbound", "Outbound", "Restaurant"] as const;
const VEHICLE_TYPES = ["Car", "Public Transport"] as const;

const rideSchema = z.object({
  direction: z.enum(["Inbound", "Outbound", "Restaurant"]),
  vehicle_type: z.enum(["Car", "Public Transport"]),
  driver: z.string(),
  departure_time: z.string().min(1, "Vertrektijd is verplicht"),
  start_location: z.string().min(1, "Startlocatie is verplicht"),
  end_location: z.string().optional(),
  total_seats: z.coerce.number().min(0),
  parking_info: z.string().optional(),
  action_required: z.boolean().optional(),
  linked_event_id: z.string().optional(),
  /** The one ride to an activity with everybody's cars in it: it has no driver of its own. */
  shared: z.boolean().optional(),
}).refine((v) => v.shared || !!v.driver.trim(), { path: ["driver"], message: "Chauffeur is verplicht" });
type RideForm = z.infer<typeof rideSchema>;

// ── Ride drawer ───────────────────────────────────────────────────────────────

export function RideDrawer({
  ride,
  defaultEventId = "",
  onClose,
  onRemove,
}: {
  /** The day a new ride starts on, inside an event's page. */
  defaultEventId?: string;
  ride: Ride | "new" | null;
  onClose: () => void;
  /** Left out where the whole car goes instead (the planning). */
  onRemove?: (r: Ride) => void;
}) {
  const createMutation = useAdminCreateRide();
  const updateMutation = useAdminUpdateRide();
  const removePassenger = useAdminRemovePassenger();
  const { data: allUsers = [] } = useAdminUsers();
  const { data: allEvents = [] } = useCalendar();
  const userNames = allUsers.map((u) => u.name);
  const isEdit = ride !== null && ride !== "new";
  // Only events that have not happened yet, plus the one this ride is already linked to.
  const linkableEvents = allEvents.filter((ev) => {
    const day = parseEventDate(ev.date);
    return !day || toDateKey(day) >= todayKey() || ev.id === (isEdit ? ride.linked_event_id : defaultEventId);
  });
  const open = ride !== null;

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    control,
    formState: { errors, isDirty },
  } = useForm<RideForm>({
    resolver: zodResolver(rideSchema),
    defaultValues: {
      direction: isEdit ? (ride.direction as RideForm["direction"]) : "Inbound",
      vehicle_type: isEdit
        ? (ride.vehicle_type as RideForm["vehicle_type"])
        : "Car",
      driver: isEdit ? ride.driver : "",
      departure_time: isEdit ? ride.departure_time.replace(" ", "T").slice(0, 16) : "",
      start_location: isEdit ? ride.start_location : "",
      end_location: isEdit ? (ride.end_location ?? "") : "",
      total_seats: isEdit ? ride.total_seats : 4,
      parking_info: isEdit ? ride.parking_info : "",
      action_required: isEdit ? ride.action_required : false,
      linked_event_id: isEdit ? (ride.linked_event_id ?? "") : defaultEventId,
      shared: isEdit && ride.direction === "Restaurant" && !ride.driver,
    },
  });
  const vehicleType = watch("vehicle_type");
  const isPT = vehicleType === "Public Transport";
  const isRestaurant = watch("direction") === "Restaurant";
  const actionRequired = watch("action_required");
  // The ride to an activity is one row with everybody's cars in it, so it has no driver or seats of its own.
  const sharedCars = isEdit && ride.direction === "Restaurant" && !ride.driver;

  async function onSubmit({ shared: _shared, ...values }: RideForm) {
    const payload = { ...values, end_location: values.end_location?.trim() || null, ...(sharedCars && { driver: undefined, total_seats: undefined }), linked_event_id: values.linked_event_id || null };
    try {
      if (isEdit) {
        await updateMutation.mutateAsync({ id: ride.id, ...payload });
        toast("success", "Rit bijgewerkt.");
      } else {
        await createMutation.mutateAsync({ ...payload, end_location: payload.end_location ?? undefined, linked_event_id: payload.linked_event_id ?? undefined, driver: values.driver, total_seats: values.total_seats });
        toast("success", "Rit aangemaakt.");
      }
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon rit niet opslaan."));
    }
  }

  async function handleRemovePassenger(p: string) {
    if (!isEdit) return;
    try {
      await removePassenger.mutateAsync({ rideId: ride.id, passenger: p });
      toast("success", `${p} verwijderd.`);
    } catch (e) {
      toast("error", errorText(e, "Kon passagier niet verwijderen."));
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={isDirty}
      title={isEdit ? "Rit wijzigen" : "Nieuwe rit"}
      subtitle={
        isEdit ? [DIRECTION_LABEL[ride.direction] ?? ride.direction, ride.driver].filter(Boolean).join(" · ") : undefined
      }
      footer={
        <DrawerFooter
          formId="ride-form"
          isPending={isPending}
          isEdit={isEdit}
        />
      }
      remove={isEdit && onRemove ? { label: "Rit verwijderen", title: "Rit verwijderen?", onConfirm: () => onRemove(ride), direct: needsRehoming(ride, allUsers) } : undefined}
    >
      <form
        id="ride-form"
        onSubmit={handleSubmit(onSubmit)}
      >
        <div className={`${SECTION} space-y-4`}>
        {!sharedCars && <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={L}>Richting</label>
            <select {...register("direction")} className={FS}>
              {/* A ride to an activity is made on the activity itself ("Ik kan rijden"), where everybody's cars are in one ride. */}
              {DIRECTIONS.filter((d) => d !== "Restaurant" || (isEdit && ride.direction === "Restaurant")).map((d) => (
                <option key={d} value={d}>
                  {DIRECTION_LABEL[d]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={L}>Voertuig</label>
            <select {...register("vehicle_type")} className={FS}>
              {VEHICLE_TYPES.map((v) => (
                <option key={v} value={v}>
                  {VEHICLE_LABEL[v]}
                </option>
              ))}
            </select>
          </div>
        </div>}

        {sharedCars ? (
          <SheetRows label="Auto's">
            {(ride.restaurant_drivers ?? []).map((d) => {
              // The driver can be among the passengers, under an older name too.
              const driver = findUser(allUsers, d.name)?.name ?? d.name;
              const others = groupPeople(d.passengers, allUsers).map((p) => p.name).filter((n) => n !== driver);
              return <SheetRow key={d.name} lead={<UserAvatar name={driver} className="h-9 w-9 text-xs" />} title={driver} sub={others.length > 0 ? `met ${listNames(others)}` : "nog niemand mee"} right={`${d.seats} plekken`} />;
            })}
            {(ride.restaurant_drivers ?? []).length === 0 && <SheetRow title="Nog geen auto's" />}
          </SheetRows>
        ) : <div>
          <label className={L}>Bestuurder of lijn</label>
          <Controller
            name="driver"
            control={control}
            render={({ field }) => (
              <NamePicker
                options={userNames}
                value={field.value}
                onChange={field.onChange}
                placeholder="Zoek naam of alias…"
                invalid={!!errors.driver}
              />
            )}
          />
          {errors.driver && <p role="alert" className="field-error">Kies wie er rijdt.</p>}
        </div>}

        <div>
          <label className={L}>Vertrektijd</label>
          <input {...register("departure_time", { onChange: (e) => { const day = dayOfTime(allEvents, watch("linked_event_id"), e.target.value, watch("direction") === "Outbound"); if (day) setValue("linked_event_id", day, { shouldDirty: true }); } })} type="datetime-local" className={`${F} ${errors.departure_time ? "input-invalid" : ""}`} />
        </div>

        <div>
          <label className={L}>Startlocatie</label>
          <Controller
            name="start_location"
            control={control}
            render={({ field }) => (
              <LocationSearchInput
                value={field.value ?? ""}
                onChange={field.onChange}
                inputClassName={`${F} ${errors.start_location ? "input-invalid" : ""}`}
                placeholder="Zoek vertrekpunt…"
              />
            )}
          />
        </div>

        <div>
          <label className={L}>Bestemming <OptionalMark /></label>
          <Controller
            name="end_location"
            control={control}
            render={({ field }) => (
              <LocationSearchInput
                value={field.value ?? ""}
                onChange={field.onChange}
                inputClassName={F}
                placeholder="Zoek eindbestemming…"
              />
            )}
          />
        </div>

        {!isPT && !sharedCars && (
          <SeatPicker
            value={Number(watch("total_seats"))}
            onChange={(n) => setValue("total_seats", n, { shouldDirty: true })}
            label="Totaal aantal plekken in de auto"
            forOther
          />
        )}

        <div>
          <label className={L}>Parkeertips <OptionalMark /></label>
          <input {...register("parking_info")} className={F} placeholder="Bijv. parkeerplaats of garage" />
        </div>
        </div>

        <div className={SECTION}>
        {isRestaurant && (
          <ToggleRow
            plain
            label="Actie vereist"
            hint="Laat een waarschuwing zien bij de rit en in Discord: neem contact op met de chauffeur."
            checked={!!actionRequired}
            onChange={() => setValue("action_required", !actionRequired, { shouldDirty: true })}
          />
        )}

        <div>
          <label className={L}>Evenement</label>
          <select {...register("linked_event_id")} className={F}>
            <option value="">Geen evenement</option>
            {linkableEvents.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.event_name} ({ev.date})
              </option>
            ))}
          </select>
        </div>
        </div>

        {isEdit && (
          <ParticipantList
            participants={ride.passengers}
            onRemove={handleRemovePassenger}
            isPending={removePassenger.isPending}
            label="Passagiers"
            removeLabel="Eruit halen"
          />
        )}
      </form>
    </AdminDrawer>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

const WAY: Record<string, string> = { Inbound: "Heen", Restaurant: "Naar een activiteit", Outbound: "Terug" };
const WAY_ORDER = ["Inbound", "Restaurant", "Outbound"];

/** What is still coming first, in the order it happens; what is over after it, the latest first. */
function inOrder(rides: Ride[]): Ride[] {
  const today = todayKey();
  const day = (r: Ride) => r.departure_time.slice(0, 10);
  const within = (a: Ride, b: Ride) => WAY_ORDER.indexOf(a.direction) - WAY_ORDER.indexOf(b.direction) || a.departure_time.localeCompare(b.departure_time);
  const ahead = rides.filter((r) => day(r) >= today).sort((a, b) => day(a).localeCompare(day(b)) || within(a, b));
  const past = rides.filter((r) => day(r) < today).sort((a, b) => day(b).localeCompare(day(a)) || within(a, b));
  return [...ahead, ...past];
}

/** All rides, or those of one event inside its page (`trip`). */
export function AdminRidesPage({ trip }: { trip?: Trip }) {
  const { data: allRides = [], isLoading } = useAdminRides();
  const { data: meals = [] } = useMeals();
  const { data: users = [] } = useAdminUsers();
  const deleteMutation = useAdminDeleteRide();
  const bulkDeleteMutation = useAdminBulkDeleteRides();
  const [way, setWay] = useState("All");
  const [drawer, setDrawer] = useState<Ride | "new" | null>(null);
  const [carCall, setCarCall] = useState(false);
  // A car with people in it: they get another car first. Kept while the sheet closes.
  const [leavingCar, setLeavingCar] = useState<Ride[]>([]);
  const [leavingOpen, setLeavingOpen] = useState(false);

  const rides = inOrder(trip ? tripRides(allRides, meals, trip) : allRides).filter((r) => way === "All" || r.direction === way);

  async function deleteMany(ids: string[]) {
    try {
      await bulkDeleteMutation.mutateAsync(ids);
      toast("success", `${countOf(ids.length, "rit", "ritten")} verwijderd.`);
    } catch (e) {
      toast("error", "Kon de ritten niet verwijderen. Probeer het opnieuw.");
      throw e;
    }
  }

  async function remove(ride: Ride) {
    if (needsRehoming(ride, users)) {
      setDrawer(null);
      setLeavingCar([ride]);
      setLeavingOpen(true);
      return;
    }
    try {
      await deleteMutation.mutateAsync(ride.id);
      toast("success", "Rit verwijderd.");
      setDrawer(null);
    } catch (e) {
      toast("error", errorText(e, "Kon de rit niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage embedded={!!trip}>
      <AdminList
        title={trip ? undefined : "Ritten"}
        items={rides}
        noun={["rit", "ritten"]}
        isLoading={isLoading}
        idOf={(r) => r.id}
        row={(r) => {
          if (r.direction === "Restaurant" && !r.driver) {
            const cars = r.restaurant_drivers ?? [];
            return {
              lead: <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sunken text-ink-2"><Utensils size={16} aria-hidden /></span>,
              title: meals.find((m) => m.id === r.linked_meal_id)?.meal_name ?? r.end_location ?? "Activiteit",
              sub: cars.length > 0 ? `${listNames(cars.map((c) => c.name))} ${cars.length === 1 ? "rijdt" : "rijden"}` : "nog geen auto's",
              right: isTimeOpen(r) ? "Tijd volgt" : formatTime(r.departure_time),
            };
          }
          const taken = groupPeople(r.passengers, users).length;
          return {
            lead: <UserAvatar name={r.driver} className="h-9 w-9 text-xs" />,
            title: r.driver || r.start_location,
            sub: [r.start_location, r.is_public_transport ? "openbaar vervoer" : `${taken} van ${r.total_seats} plekken`].filter(Boolean).join(" · "),
            right: isTimeOpen(r) ? "Tijd volgt" : formatTime(r.departure_time),
          };
        }}
        groupOf={(r) => `${WAY[r.direction] ?? r.direction} · ${formatDayShort(r.departure_time.slice(0, 10))}`}
        onOpen={setDrawer}
        matches={(r, q) => `${r.driver} ${(r.restaurant_drivers ?? []).map((d) => d.name).join(" ")} ${r.start_location} ${WAY[r.direction] ?? ""}`.toLowerCase().includes(q)}
        onNew={() => setDrawer("new")}
        newLabel="Nieuwe rit"
        filters={
          <AdminFilter label="Richting" value={way} onChange={setWay} options={[{ value: "All", label: "Alle" }, ...WAY_ORDER.map((d) => ({ value: d, label: WAY[d] }))]} />
        }
        filterText={way === "All" ? null : `Alleen: ${WAY[way]}`}
        onClearFilter={() => setWay("All")}
        // Inside an event this button is on the planning.
        options={trip ? [] : [{ label: "Auto's vragen in Discord", onClick: () => setCarCall(true) }]}
        onDeleteMany={deleteMany}
        emptyIcon={<Car size={22} />}
      />

      <RemoveCarSheet rides={leavingCar} open={leavingOpen} onClose={() => setLeavingOpen(false)} />
      <CarCallSheet open={carCall} onClose={() => setCarCall(false)} />
      <RideDrawer
        key={typeof drawer === "object" && drawer !== null ? drawer.id : (drawer ?? "none")}
        // As it is now: a passenger taken off it is gone from the list below too.
        ride={drawer && drawer !== "new" ? allRides.find((r) => r.id === drawer.id) ?? drawer : drawer}
        defaultEventId={trip && defaultTripDayId(trip)}
        onClose={() => setDrawer(null)}
        onRemove={(r) => void remove(r)}
      />
    </AdminPage>
  );
}
