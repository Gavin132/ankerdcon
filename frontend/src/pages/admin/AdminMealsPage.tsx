import { errorText } from "../../utils/errorText";
import { useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { UtensilsCrossed } from "lucide-react";
import { LocationSearchInput } from "../../components/common/LocationSearchInput";
import { countOf, formatAmount, formatDateTime } from "../../utils/format";
import {
  useAdminMeals,
  useAdminCreateMeal,
  useAdminUpdateMeal,
  useAdminDeleteMeal,
  useAdminRemoveMealParticipant,
  useAdminBulkDeleteMeals,
} from "../../hooks/useAdmin";
import { useCalendar } from "../../hooks/useCalendar";
import { useMealCategories } from "../../hooks/useMeals";
import { dayOfTime, defaultTripDayId, tripMeals, type Trip } from "../../utils/trips";
import { ClosedRow } from "../../components/trip/ClosedRow";
import { SheetRows } from "../../components/trip/SheetRow";
import { AdminDrawer } from "./AdminDrawer";
import { toast } from "../../store/toast.store";
import type { Meal } from "../../types";
import { nextFirst } from "../../utils/date";
import { F, L, SECTION } from "./styles";
import { AdminList } from "./components/AdminList";
import { AdminPage } from "./components/AdminPage";
import { ToggleRow } from "../../components/common/ToggleRow";
import { DrawerFooter } from "./components/DrawerFooter";
import { ParticipantList } from "./components/ParticipantList";

const optStr = (v: unknown) => (v == null ? "" : v);

const mealSchema = z.object({
  meal_name: z.string().min(1, "Naam is verplicht"),
  time: z.string().min(1, "Tijdstip is verplicht"),
  location: z.string().optional(),
  maps_url: z.preprocess(optStr, z.string()).optional(),
  cost: z.coerce.number().min(0),
  transport_needed: z.boolean().optional(),
  linked_event_id: z.preprocess(optStr, z.string()).optional(),
  category_id: z.preprocess(optStr, z.string()).optional(),
  website: z.preprocess(optStr, z.string()).optional(),
  menu_url: z.preprocess(optStr, z.string()).optional(),
  description: z.preprocess(optStr, z.string()).optional(),
  dietary_options: z.preprocess(optStr, z.string()).optional(),
  parking_info: z.preprocess(optStr, z.string()).optional(),
  extra_notes: z.preprocess(optStr, z.string()).optional(),
});
type MealForm = z.infer<typeof mealSchema>;

// ── Meal drawer ───────────────────────────────────────────────────────────────

function MealDrawer({
  meal,
  defaultEventId = "",
  onClose,
  onRemove,
}: {
  /** The day a new activity starts on, inside an event's page. */
  defaultEventId?: string;
  meal: Meal | "new" | null;
  onClose: () => void;
  onRemove: (m: Meal) => void;
}) {
  const createMutation = useAdminCreateMeal();
  const updateMutation = useAdminUpdateMeal();
  const removeParticipant = useAdminRemoveMealParticipant();
  const { data: allEvents = [] } = useCalendar();
  const { data: categories = [] } = useMealCategories();
  const isEdit = meal !== null && meal !== "new";
  const open = meal !== null;

  const {
    register,
    control,
    handleSubmit,
    watch,
    setValue,
    formState: { errors, isDirty },
  } = useForm<MealForm>({
    resolver: zodResolver(mealSchema),
    defaultValues: {
      meal_name: isEdit ? meal.meal_name : "",
      time: isEdit ? meal.time : "",
      location: isEdit ? meal.location : "",
      maps_url: isEdit ? (meal.maps_url ?? "") : "",
      cost: isEdit ? meal.cost : 0,
      transport_needed: isEdit ? meal.transport_needed : false,
      linked_event_id: isEdit ? (meal.linked_event_id ?? "") : defaultEventId,
      category_id: isEdit ? (meal.category_id ?? "") : "",
      website: isEdit ? (meal.website ?? "") : "",
      menu_url: isEdit ? (meal.menu_url ?? "") : "",
      description: isEdit ? (meal.description ?? "") : "",
      dietary_options: isEdit ? (meal.dietary_options ?? "") : "",
      parking_info: isEdit ? (meal.parking_info ?? "") : "",
      extra_notes: isEdit ? (meal.extra_notes ?? "") : "",
    },
  });

  const [row, setRow] = useState<string | null>(null);
  const transportNeeded = watch("transport_needed");

  async function onSubmit(values: MealForm) {
    const payload = {
      ...values,
      linked_event_id: values.linked_event_id || null,
      category_id: values.category_id || undefined,
      maps_url: values.maps_url || null,
      website: values.website || null,
      menu_url: values.menu_url || null,
      description: values.description || null,
      dietary_options: values.dietary_options || null,
      parking_info: values.parking_info || null,
      extra_notes: values.extra_notes || null,
    };
    try {
      if (isEdit) {
        await updateMutation.mutateAsync({ id: meal.id, ...payload });
        toast("success", "Activiteit bijgewerkt.");
      } else {
        await createMutation.mutateAsync(payload);
        toast("success", `${values.meal_name} aangemaakt.`);
      }
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon activiteit niet opslaan."));
    }
  }

  async function handleRemove(p: string) {
    if (!isEdit) return;
    try {
      await removeParticipant.mutateAsync({ mealId: meal.id, participant: p });
      toast("success", `${p} verwijderd.`);
    } catch (e) {
      toast("error", errorText(e, "Kon deelnemer niet verwijderen."));
    }
  }

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <AdminDrawer
      open={open}
      onClose={onClose}
      dirty={isDirty}
      title={isEdit ? "Activiteit wijzigen" : "Nieuwe activiteit"}
      subtitle={isEdit ? meal.meal_name : undefined}
      footer={
        <DrawerFooter
          formId="meal-form"
          isPending={isPending}
          isEdit={isEdit}
        />
      }
      remove={isEdit ? { label: "Activiteit verwijderen", title: `${meal.meal_name} verwijderen?`, message: "Aanmeldingen en ritten hiernaartoe verdwijnen ook. Wie was aangemeld krijgt een bericht.", onConfirm: () => onRemove(meal) } : undefined}
    >
      <form
        id="meal-form"
        onSubmit={handleSubmit(onSubmit)}
      >
        <div className={`${SECTION} space-y-4`}>
        <div>
          <label className={L}>Naam</label>
          <input
            {...register("meal_name")}
            className={`${F} ${errors.meal_name ? "input-invalid" : ""}`}
            placeholder="Pizzeria Roma"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={L}>Datum & tijd</label>
            <input {...register("time", { onChange: (e) => { const day = dayOfTime(allEvents, watch("linked_event_id"), e.target.value, true); if (day) setValue("linked_event_id", day, { shouldDirty: true }); } })} type="datetime-local" className={`${F} ${errors.time ? "input-invalid" : ""}`} />
          </div>
          <div>
            <label className={L}>Kosten (€)</label>
            <input
              {...register("cost")}
              type="number"
              min={0}
              step={0.01}
              className={F}
              placeholder="12.50"
            />
          </div>
        </div>

        <div>
          <label className={L}>Locatie</label>
          <Controller
            name="location"
            control={control}
            render={({ field }) => (
              <LocationSearchInput
                value={field.value ?? ""}
                onChange={field.onChange}
                inputClassName={F}
              />
            )}
          />
        </div>

        <ToggleRow
          plain
          label="Vervoer nodig"
          checked={!!transportNeeded}
          onChange={() => setValue("transport_needed", !transportNeeded, { shouldDirty: true })}
        />

        </div>

        <div className={`${SECTION} !mt-4`}>
          {categories.length > 0 && (
            <div>
              <label className={L}>Categorie</label>
              <select {...register("category_id")} className={F}>
                {!isEdit && <option value="">Standaard</option>}
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className={L}>Evenement</label>
            <select
              {...register("linked_event_id")}
              className={F}
            >
              <option value="">Geen evenement</option>
              {allEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.event_name} ({ev.date})
                </option>
              ))}
            </select>
          </div>
        </div>

        <SheetRows className="mt-5" label="Meer">
          <ClosedRow label="Links en beschrijving" answer={[watch("website"), watch("menu_url"), watch("maps_url"), watch("description")].some(Boolean) ? "Ingevuld" : undefined} open={row === "links"} onToggle={() => setRow(row === "links" ? null : "links")}>
        <div>
          <label className={L}>Google Maps-link</label>
          <input
            {...register("maps_url")}
            className={F}
            placeholder="https://maps.app.goo.gl/…"
          />
          <p className="field-hint">Alleen nodig als de kaart de verkeerde plek vindt.</p>
        </div>

          <div>
            <label className={L}>Website restaurant</label>
            <input
              {...register("website")}
              className={F}
              placeholder="https://restauranturl.nl"
            />
          </div>

          <div>
            <label className={L}>Link naar menu</label>
            <input
              {...register("menu_url")}
              className={F}
              placeholder="https://restauranturl.nl/menu"
            />
          </div>

          <div>
            <label className={L}>Beschrijving / sfeer</label>
            <textarea
              {...register("description")}
              rows={3}
              className={`${F} resize-none`}
              placeholder="Extra context over het restaurant, sfeer, dresscode…"
            />
          </div>
          </ClosedRow>
          <ClosedRow label="Dieet, parkeren, notities" answer={[watch("dietary_options"), watch("parking_info"), watch("extra_notes")].some(Boolean) ? "Ingevuld" : undefined} open={row === "info"} onToggle={() => setRow(row === "info" ? null : "info")}>

          <div>
            <label className={L}>Dieetopties</label>
            <textarea
              {...register("dietary_options")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="Vegetarisch, vegan, glutenvrij beschikbaar…"
            />
          </div>

          <div>
            <label className={L}>Parkeerinfo</label>
            <textarea
              {...register("parking_info")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="Parkeergarage op 200m, gratis na 18:00…"
            />
          </div>

          <div>
            <label className={L}>Extra notities</label>
            <textarea
              {...register("extra_notes")}
              rows={2}
              className={`${F} resize-none`}
              placeholder="Reservering vereist, ID meenemen…"
            />
          </div>
          </ClosedRow>
        </SheetRows>

        {isEdit && (
          <ParticipantList
            participants={meal.participants}
            onRemove={handleRemove}
            isPending={removeParticipant.isPending}
          />
        )}
      </form>
    </AdminDrawer>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

/** All activities, or those of one event inside its page (`trip`). */
export function AdminMealsPage({ trip }: { trip?: Trip }) {
  const { data: allMeals = [], isLoading } = useAdminMeals();
  const meals = nextFirst(trip ? tripMeals(allMeals, trip) : allMeals, (m) => m.time);
  const deleteMutation = useAdminDeleteMeal();
  const bulkDeleteMutation = useAdminBulkDeleteMeals();
  const [drawer, setDrawer] = useState<Meal | "new" | null>(null);

  async function deleteMany(ids: string[]) {
    try {
      await bulkDeleteMutation.mutateAsync(ids);
      toast("success", `${countOf(ids.length, "activiteit", "activiteiten")} verwijderd.`);
    } catch (e) {
      toast("error", "Kon de activiteiten niet verwijderen. Probeer het opnieuw.");
      throw e;
    }
  }

  async function remove(meal: Meal) {
    try {
      await deleteMutation.mutateAsync(meal.id);
      toast("success", `${meal.meal_name} verwijderd.`);
      setDrawer(null);
    } catch (e) {
      toast("error", errorText(e, "Kon de activiteit niet verwijderen. Probeer het opnieuw."));
    }
  }

  return (
    <AdminPage embedded={!!trip}>
      <AdminList
        title={trip ? undefined : "Activiteiten"}
        items={meals}
        noun={["activiteit", "activiteiten"]}
        isLoading={isLoading}
        idOf={(m) => m.id}
        row={(m) => ({
          title: m.meal_name,
          sub: [formatDateTime(m.time), m.location].filter(Boolean).join(" · "),
          // Free is the normal case for everything but dinner.
          right: m.cost > 0 ? formatAmount(m.cost) : undefined,
        })}
        onOpen={setDrawer}
        matches={(m, q) => `${m.meal_name} ${m.location ?? ""}`.toLowerCase().includes(q)}
        onNew={() => setDrawer("new")}
        newLabel="Nieuwe activiteit"
        onDeleteMany={deleteMany}
        emptyIcon={<UtensilsCrossed size={22} />}
      />

      <MealDrawer
        key={typeof drawer === "object" && drawer !== null ? drawer.id : (drawer ?? "none")}
        meal={drawer && drawer !== "new" ? allMeals.find((m) => m.id === drawer.id) ?? drawer : drawer}
        defaultEventId={trip && defaultTripDayId(trip)}
        onClose={() => setDrawer(null)}
        onRemove={(m) => void remove(m)}
      />
    </AdminPage>
  );
}
