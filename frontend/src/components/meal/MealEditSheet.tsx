import { useEffect, useState } from "react";
import { MapPin, Save, Trash2 } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { SheetSection } from "../trip/SheetSection";
import { Button } from "../common/Button";
import { CategoryPicker } from "./CategoryPicker";
import { useDeleteMeal, useMealCategories, useUpdateMeal } from "../../hooks/useMeals";
import { parsePrice } from "../../utils/price";
import { mealCategory } from "../../utils/mealCategory";
import { toast } from "../../store/toast.store";
import type { CalendarEvent, Meal } from "../../types";
import { ToggleRow } from "../common/ToggleRow";

interface MealEditSheetProps {
  open: boolean;
  onClose: () => void;
  meal: Meal;
  events: CalendarEvent[];
  /** Called once the activity is gone, so the page showing it can leave. */
  onDeleted: () => void;
}

/**
 * Lets whoever created the activity — or an admin — fix it afterwards, or remove
 * it. Same
 * fields as "Activiteit toevoegen" (TripMealSheet), plus which event it's
 * linked to; the more detailed practical fields (website, menu, dieet,
 * parkeren, notities) stay admin-only, edited from the admin panel.
 */
export function MealEditSheet({ open, onClose, meal, events, onDeleted }: MealEditSheetProps) {
  const updateMutation = useUpdateMeal();
  const deleteMutation = useDeleteMeal();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { data: categories = [] } = useMealCategories();
  const [categoryId, setCategoryId] = useState<string | null>(meal.category_id ?? meal.category?.id ?? null);
  const [name, setName] = useState(meal.meal_name);
  const [time, setTime] = useState(meal.time);
  const [location, setLocation] = useState(meal.location);
  const [mapsUrl, setMapsUrl] = useState(meal.maps_url ?? "");
  const [cost, setCost] = useState(meal.cost ? String(meal.cost) : "");
  const [transport, setTransport] = useState(meal.transport_needed);
  const [linkedEventId, setLinkedEventId] = useState(meal.linked_event_id ?? "");

  useEffect(() => {
    if (!open) return;
    setName(meal.meal_name);
    setTime(meal.time);
    setLocation(meal.location);
    setMapsUrl(meal.maps_url ?? "");
    setCost(meal.cost ? String(meal.cost) : "");
    setTransport(meal.transport_needed);
    setLinkedEventId(meal.linked_event_id ?? "");
    setCategoryId(meal.category_id ?? meal.category?.id ?? null);
    setConfirmDelete(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // What is on screen follows the soort picked now, falling back to the one it has.
  const category = categories.find((c) => c.id === categoryId) ?? mealCategory(meal);
  const badCost = category.has_cost && parsePrice(cost) === null;
  const canSave = name.trim().length > 0 && time.length > 0 && !badCost;

  async function remove() {
    try {
      await deleteMutation.mutateAsync(meal.id);
      toast("success", `${meal.meal_name} verwijderd.`);
      onClose();
      onDeleted();
    } catch {
      toast("error", "Kon de activiteit niet verwijderen. Probeer opnieuw.");
    }
  }

  async function save() {
    if (!canSave) return;
    try {
      await updateMutation.mutateAsync({
        id: meal.id,
        payload: {
          meal_name: name.trim(),
          time,
          location: location.trim(),
          maps_url: mapsUrl.trim() || null,
          cost: category.has_cost ? parsePrice(cost) ?? 0 : 0,
          transport_needed: category.has_transport && transport,
          linked_event_id: linkedEventId || null,
          category_id: category.id || undefined,
        },
      });
      toast("success", "Activiteit bijgewerkt!");
      onClose();
    } catch {
      toast("error", "Kon de activiteit niet opslaan. Probeer opnieuw.");
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      guard
      title="Activiteit bewerken"
      subtitle={meal.meal_name}
      headerExtra={categories.length === 0 ? undefined : <CategoryPicker hideLabel categories={categories} value={category.id} onChange={(c) => setCategoryId(c.id)} />}
      footer={
        <Button onClick={save} loading={updateMutation.isPending} disabled={!canSave} className="w-full">
          <Save size={16} />
          Wijzigingen opslaan
        </Button>
      }
    >
      <SheetSection className="space-y-4">
        <div>
          <label htmlFor="meal-edit-name" className="field-label">{category.is_meal ? "Wat gaan we eten?" : "Wat gaan we doen?"}</label>
          <input
            id="meal-edit-name"
            className="input-field"
            placeholder={category.is_meal ? "Pizza" : "Bowlen of groepsfoto"}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div className={category.has_cost ? "grid grid-cols-1 gap-3 min-[420px]:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]" : ""}>
          <div>
            <label htmlFor="meal-edit-time" className="field-label">Datum & tijd</label>
            <input id="meal-edit-time" type="datetime-local" className="input-field" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          {category.has_cost && (
            <div>
              <label htmlFor="meal-edit-cost" className="field-label">Prijs p.p.</label>
              <div className="relative">
                <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3">€</span>
                <input
                  id="meal-edit-cost"
                  className="input-field pl-8"
                  inputMode="decimal"
                  placeholder="0,00"
                  maxLength={100}
                  value={cost}
                  onChange={(e) => setCost(e.target.value)}
                  aria-invalid={badCost}
                />
              </div>
              {badCost && <p role="alert" className="field-error">Vul een bedrag in, zoals 12,50.</p>}
            </div>
          )}
        </div>

        <div>
          <label htmlFor="meal-edit-location" className="field-label">Waar?</label>
          <div className="relative">
            <MapPin size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              id="meal-edit-location"
              className="input-field pl-10"
              placeholder={category.is_meal ? "Naam of adres van het restaurant" : "Naam of adres van de plek"}
              maxLength={120}
              value={location}
              onChange={(e) => setLocation(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label htmlFor="meal-edit-maps-url" className="field-label">Google Maps-link</label>
          <input
            id="meal-edit-maps-url"
            type="url"
            className="input-field"
            placeholder="https://maps.app.goo.gl/..."
            value={mapsUrl}
            onChange={(e) => setMapsUrl(e.target.value)}
          />
          <p className="field-hint">Een link geeft een exacte pin.</p>
        </div>

        <div>
          <label htmlFor="meal-edit-linked-event" className="field-label">Gekoppeld evenement</label>
          <select
            id="meal-edit-linked-event"
            className="input-field"
            value={linkedEventId}
            onChange={(e) => setLinkedEventId(e.target.value)}
          >
            <option value="">— Geen evenement —</option>
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.event_name} ({ev.date})
              </option>
            ))}
          </select>
        </div>
      </SheetSection>

      {category.has_transport && (
        <SheetSection>
          <ToggleRow
            plain
            label="Vervoer regelen"
            hint="Mensen kunnen zich aanmelden voor een rit"
            checked={transport}
            onChange={() => setTransport((v) => !v)}
          />
        </SheetSection>
      )}

      {/* Removing is a different thing from saving, so it sits apart and asks first. */}
      <SheetSection>
        {confirmDelete ? (
          <div className="space-y-3 rounded-xl border-1.5 border-bad-line bg-bad-soft p-3.5">
            <p className="text-[13px] leading-snug text-bad">
              <b>{meal.meal_name}</b> verwijderen?
              {meal.participants.length > 0 &&
                ` ${meal.participants.length} ${meal.participants.length === 1 ? "aanmelding gaat" : "aanmeldingen gaan"} mee.`}
              {meal.transport_needed && " De rit ernaartoe wordt ook verwijderd."} Dit kan niet ongedaan worden.
            </p>
            <div className="flex gap-2">
              <Button variant="danger" onClick={remove} loading={deleteMutation.isPending} className="flex-1">
                <Trash2 size={16} />
                Ja, verwijderen
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={deleteMutation.isPending} className="flex-1">
                Annuleren
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="flex items-center gap-2 text-[13px] font-semibold text-bad transition-opacity hover:opacity-80"
          >
            <Trash2 size={14} />
            Activiteit verwijderen
          </button>
        )}
      </SheetSection>
    </TripSheet>
  );
}
