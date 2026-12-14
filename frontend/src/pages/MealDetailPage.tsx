import { useState } from "react";
import { SomeoneElseSheet } from "../components/common/SomeoneElseSheet";
import { useMealSignup } from "../hooks/useMealSignup";
import { whoText } from "../utils/signup";
import { useParams } from "react-router-dom";
import { Car, Pencil, UtensilsCrossed } from "lucide-react";
import { useMeals } from "../hooks/useMeals";
import { useCalendar } from "../hooks/useCalendar";
import { useRides } from "../hooks/useRides";
import { useUsers, useCurrentUser, useMyNames } from "../hooks/useUsers";
import { useSmartBack } from "../hooks/useSmartBack";
import { useIsViewer } from "../hooks/useIsViewer";
import { toast } from "../store/toast.store";
import { routes } from "../config/routes";
import { DetailTopbar } from "../components/detail/DetailTopbar";
import { LinkedEventCard } from "../components/detail/LinkedEventCard";
import { MealHero } from "../components/meal/MealHero";
import { MealLinks } from "../components/meal/MealLinks";
import { MealPractical } from "../components/meal/MealPractical";
import { MealEditSheet } from "../components/meal/MealEditSheet";
import { RestaurantDetailActions } from "../components/ride/RestaurantDetailActions";
import { RestaurantQuickDriverModal } from "../components/transport/RestaurantQuickDriverModal";
import { mealCategory } from "../utils/mealCategory";
import { DetailSkeleton } from "../components/common/Skeleton";

export function MealDetailPage() {
  const { id } = useParams<{ id: string }>();
  const goBack = useSmartBack(routes.currentTrip.tab("overview"));
  const [quickRideOpen, setQuickRideOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const { data: meals = [], isLoading } = useMeals();
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const { data: users = [] } = useUsers();
  const { data: me } = useCurrentUser();
  const { isMine } = useMyNames();
  const viewer = useIsViewer();


  const meal = meals.find((m) => m.id === id);
  const signup = useMealSignup(meal);
  const [othersOpen, setOthersOpen] = useState(false);
  const linkedEvent = meal?.linked_event_id
    ? events.find((e) => e.id === meal.linked_event_id)
    : undefined;
  const restaurantRide = meal
    ? rides.find((r) => r.direction === "Restaurant" && r.linked_meal_id === meal.id)
    : undefined;

  const userNames = users.map((u) => u.name);
  const participants = meal?.participants ?? [];
  const canEdit = !!meal && !!me && (me.is_admin || isMine(meal.created_by));

  async function onShare() {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: meal?.meal_name, url });
      } catch {
        // user cancelled the share sheet — not an error
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("success", "Link gekopieerd!");
    } catch {
      toast("error", "Kon de link niet kopiëren.");
    }
  }

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-paper">
        <DetailTopbar title="Laden…" onBack={goBack} />
        <DetailSkeleton />
      </div>
    );
  }

  if (!meal) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-paper px-4 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-sunken text-ink-3">
          <UtensilsCrossed size={22} />
        </span>
        <p className="text-sm font-semibold text-ink">Activiteit niet gevonden</p>
        <button onClick={goBack} className="text-xs font-semibold text-brand-text hover:underline">
          Terug
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-paper">
      <DetailTopbar
        title="Activiteit"
        plainTitle
        onBack={goBack}
        onShare={onShare}
        actions={
          canEdit && (
            <button
              type="button"
              onClick={() => setEditOpen(true)}
              title="Activiteit bewerken"
              aria-label="Activiteit bewerken"
              className="icon-btn"
            >
              <Pencil size={16} />
            </button>
          )
        }
      />

      <div className="mx-auto max-w-3xl space-y-5 px-4 pb-10 pt-5 sm:pt-8">
        <MealHero
          meal={meal}
          linkedEvent={linkedEvent}
          onRsvpClick={signup.joinSelf}
          onCancelClick={signup.leaveSelf}
          onOthersClick={() => setOthersOpen(true)}
        />

        {/* ── Transport for this meal — leads the page, same as the ride
              detail page's own car list. ─────────────────────────────── */}
        {restaurantRide ? (
          <RestaurantDetailActions ride={restaurantRide} userNames={userNames} users={users} linkedMeal={meal} />
        ) : (
          // A read-only member cannot offer a ride, so there is nothing to ask of them.
          mealCategory(meal).has_transport && meal.transport_needed && linkedEvent && !viewer && (
            <div className="card-surface flex items-center gap-3 p-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sunken text-ink">
                <Car size={16} />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block text-sm font-semibold text-ink">Nog geen rit</span>
                <span className="block text-xs text-ink-3">Bied een rit aan</span>
              </span>
              <button type="button" onClick={() => setQuickRideOpen(true)} className="btn-primary px-4">
                Ik rijd
              </button>
            </div>
          )
        )}

        <MealPractical meal={meal} />
        <MealLinks website={meal.website} menuUrl={meal.menu_url} />
        {linkedEvent && <LinkedEventCard event={linkedEvent} />}
      </div>

      {linkedEvent && (
        <RestaurantQuickDriverModal
          open={quickRideOpen}
          onClose={() => setQuickRideOpen(false)}
          event={linkedEvent}
          meal={meal}
          existingRide={restaurantRide}
        />
      )}

      <SomeoneElseSheet
        open={othersOpen}
        onClose={() => setOthersOpen(false)}
        title="Iemand anders"
        subtitle={meal.meal_name}
        pending={signup.pending}
        add={{
          title: "Aanmelden",
          options: userNames.filter((n) => !participants.includes(n)),
          run: signup.addOthers,
          label: (n) => `${whoText(n)} aanmelden`,
        }}
        remove={{ title: "Afmelden", options: participants, run: signup.removeOthers, label: (n) => `${whoText(n)} afmelden` }}
      />

      {canEdit && (
        <MealEditSheet
          open={editOpen}
          onClose={() => setEditOpen(false)}
          meal={meal}
          events={events}
          onDeleted={goBack}
        />
      )}
    </div>
  );
}
