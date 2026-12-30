import { errorText } from "../../utils/errorText";
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { SheetSection } from "../trip/SheetSection";
import { SheetDanger } from "../trip/SheetDanger";
import { SheetRows } from "../trip/SheetRow";
import { ClosedRow } from "../trip/ClosedRow";
import { Button } from "../common/Button";
import { CategoryPicker } from "./CategoryPicker";
import { useDeleteMeal, useMealCategories, useUpdateMeal } from "../../hooks/useMeals";
import { parsePrice } from "../../utils/price";
import { mealCategory } from "../../utils/mealCategory";
import { toast } from "../../store/toast.store";
import type { CalendarEvent, Meal } from "../../types";
import { formatDate } from "../../utils/format";
import { showMissing } from "../../utils/missingField";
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
  const formRef = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState<"maps" | "event" | null>(null);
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
    setRow(null);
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
    } catch (e) {
      toast("error", errorText(e, "Kon de activiteit niet verwijderen. Probeer opnieuw."));
    }
  }

  async function save() {
    if (!canSave) {
      if (!showMissing(formRef.current)) document.getElementById("meal-edit-cost")?.focus();
      return;
    }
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
    } catch (e) {
      toast("error", errorText(e, "Kon de activiteit niet opslaan. Probeer opnieuw."));
    }
  }

  const signedUp = meal.participants.length;
  const deleteMessage = `${signedUp > 0 ? `${signedUp} ${signedUp === 1 ? "aanmelding gaat" : "aanmeldingen gaan"} mee. ` : ""}${
    meal.transport_needed ? "De rit ernaartoe wordt ook verwijderd. " : ""
  }Dit kan niet ongedaan worden gemaakt.`;

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      guard
      title="Activiteit wijzigen"
      subtitle={meal.meal_name}
      headerExtra={categories.length === 0 ? undefined : <CategoryPicker hideLabel categories={categories} value={category.id} onChange={(c) => setCategoryId(c.id)} />}
      footer={
        <Button onClick={save} loading={updateMutation.isPending} className="w-full">
          Opslaan
        </Button>
      }
    >
      <div ref={formRef}>
      <SheetSection className="space-y-4">
        <div>
          <label htmlFor="meal-edit-name" className="field-label">{category.is_meal ? "Wat gaan we eten?" : "Wat gaan we doen?"}</label>
          <input
            id="meal-edit-name"
            aria-required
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
            <input id="meal-edit-time" type="datetime-local" aria-required className="input-field" value={time} onChange={(e) => setTime(e.target.value)} />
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

        <SheetRows label="Gegevens">
          <ClosedRow label="Google Maps-link" answer={mapsUrl.trim() ? "Ingevuld" : ""} open={row === "maps"} onToggle={() => setRow(row === "maps" ? null : "maps")}>
            <input
              id="meal-edit-maps-url"
              aria-label="Google Maps-link"
              type="url"
              className="input-field"
              placeholder="https://maps.app.goo.gl/..."
              value={mapsUrl}
              onChange={(e) => setMapsUrl(e.target.value)}
            />
          </ClosedRow>
          <ClosedRow label="Evenement" answer={events.find((ev) => ev.id === linkedEventId)?.event_name} emptyLabel="Kiezen" open={row === "event"} onToggle={() => setRow(row === "event" ? null : "event")}>
            <select
              id="meal-edit-linked-event"
              aria-label="Evenement"
              className="input-field"
              value={linkedEventId}
              onChange={(e) => setLinkedEventId(e.target.value)}
            >
              <option value="">Geen evenement</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.event_name} ({formatDate(ev.date)})
                </option>
              ))}
            </select>
          </ClosedRow>
        </SheetRows>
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

      <SheetSection>
        <SheetDanger
          label="Activiteit verwijderen"
          title={`${meal.meal_name} verwijderen?`}
          message={deleteMessage}
          onConfirm={() => void remove()}
          disabled={deleteMutation.isPending}
        />
      </SheetSection>
      </div>
    </TripSheet>
  );
}
