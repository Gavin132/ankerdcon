import { errorText } from "../../utils/errorText";
import { parsePrice } from "../../utils/price";
import { useEffect, useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { TripSheet } from "./TripSheet";
import { SheetSection } from "./SheetSection";
import { splitWhere } from "../../utils/whereField";
import { Button } from "../common/Button";
import { CategoryPicker } from "../meal/CategoryPicker";
import { DayChips } from "./DayChips";
import { useCreateMeal, useMealCategories } from "../../hooks/useMeals";
import { defaultCategory } from "../../utils/mealCategory";
import { toast } from "../../store/toast.store";
import { toDateKey, todayKey } from "../../utils/date";
import type { Trip } from "../../utils/trips";
import { showMissing } from "../../utils/missingField";
import { ToggleRow } from "../common/ToggleRow";

interface TripMealSheetProps {
  open: boolean;
  onClose: () => void;
  trip: Trip;
}

/** The trip's next day that isn't over, else its last. */
function defaultDayId(trip: Trip): string {
  const today = todayKey();
  return (trip.days.find((d) => toDateKey(d.date) >= today) ?? trip.days[trip.days.length - 1]).ev.id;
}

/**
 * Anyone can plan an activity for the trip: a meal, bowling, the group photo.
 * The chosen soort decides what the form asks (a price, a car) and what the
 * page has afterwards (signing up). It's linked to the chosen day of the trip,
 * shows up in the Activiteiten tile straight away and (like one made in the
 * admin panel) notifies everyone subscribed to new activities.
 */
export function TripMealSheet({ open, onClose, trip }: TripMealSheetProps) {
  const createMutation = useCreateMeal();
  const formRef = useRef<HTMLDivElement>(null);
  const { data: categories = [] } = useMealCategories();
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [dayId, setDayId] = useState(() => defaultDayId(trip));
  const [time, setTime] = useState("19:00");
  // One field for either: a pasted link is the Maps link, anything else the place's name or address.
  const [where, setWhere] = useState("");
  const [cost, setCost] = useState("");
  const [transport, setTransport] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDayId(defaultDayId(trip));
    setTime("19:00");
    setWhere("");
    setCost("");
    setTransport(false);
    setCategoryId(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Until someone picks one, the first soort (normally Eten) is selected.
  const category = categories.find((c) => c.id === categoryId) ?? defaultCategory(categories);
  const day = trip.days.find((d) => d.ev.id === dayId) ?? trip.days[0];
  const badCost = category.has_cost && parsePrice(cost) === null;
  const canSave = name.trim().length > 0 && time.length > 0 && !badCost;

  async function save() {
    if (!canSave) {
      if (!showMissing(formRef.current)) document.getElementById("meal-cost")?.focus();
      return;
    }
    try {
      await createMutation.mutateAsync({
        meal_name: name.trim(),
        time: `${toDateKey(day.date)}T${time}`,
        ...splitWhere(where),
        cost: category.has_cost && cost.trim() ? String(parsePrice(cost) ?? 0) : undefined,
        transport_needed: category.has_transport && transport,
        linked_event_id: day.ev.id,
        category_id: category.id || undefined,
      });
      toast("success", `${name.trim()} toegevoegd`);
      onClose();
    } catch (e) {
      toast("error", errorText(e, "Kon de activiteit niet toevoegen. Probeer opnieuw."));
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      guard
      title="Activiteit toevoegen"
      subtitle={trip.title}
      headerExtra={categories.length === 0 ? undefined : <CategoryPicker hideLabel categories={categories} value={category.id} onChange={(c) => setCategoryId(c.id)} />}
      footer={
        <Button onClick={save} loading={createMutation.isPending} className="w-full">
          Activiteit opslaan
        </Button>
      }
    >
      <div ref={formRef}>
      <SheetSection className="space-y-4">
        <div>
          <label htmlFor="meal-name" className="field-label">{category.is_meal ? "Wat gaan we eten?" : "Wat gaan we doen?"}</label>
          <input
            id="meal-name"
            aria-required
            className="input-field"
            placeholder={category.is_meal ? "Pizza" : "Bowlen of groepsfoto"}
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        {trip.days.length > 1 && (
          <div>
            <p className="field-label">Dag</p>
            <DayChips days={trip.days} value={dayId} onChange={(id) => id && setDayId(id)} />
          </div>
        )}

        <div className={category.has_cost ? "grid grid-cols-2 gap-3" : "max-w-[150px]"}>
          <div>
            <label htmlFor="meal-time" className="field-label">Tijd</label>
            <input id="meal-time" type="time" aria-required className="input-field" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          {category.has_cost && (
            <div>
              <label htmlFor="meal-cost" className="field-label">Prijs p.p.</label>
              <div className="relative">
                <span aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3">€</span>
                <input
                  id="meal-cost"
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
          <label htmlFor="meal-where" className="field-label">Waar?</label>
          <div className="relative">
            <MapPin size={16} aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-3" />
            <input
              id="meal-where"
              className="input-field pl-10"
              placeholder={category.is_meal ? "Luigi's, adres of Maps-link" : "Naam, adres of Maps-link"}
              maxLength={500}
              value={where}
              onChange={(e) => setWhere(e.target.value)}
            />
          </div>
          <p className="field-hint">Plak een Google Maps-link voor een exacte pin.</p>
        </div>
      </SheetSection>

      {/* A real switch, so it reads as an on/off choice rather than an input. */}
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
      </div>
    </TripSheet>
  );
}
