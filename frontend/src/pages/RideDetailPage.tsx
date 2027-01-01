import { errorText } from "../utils/errorText";
import { LoadFailed } from "../components/common/LoadFailed";
import { useState } from "react";
import { SomeoneElseSheet } from "../components/common/SomeoneElseSheet";
import { useRideSignup } from "../hooks/useRideSignup";
import { getRideStatus } from "../utils/rides";
import { whoText } from "../utils/signup";
import { useParams } from "react-router-dom";
import { Car, Pencil, Trash2 } from "lucide-react";
import { useDeleteRide, useRides } from "../hooks/useRides";
import { askConfirm } from "../store/confirm.store";
import { useCalendar } from "../hooks/useCalendar";
import { useMeals } from "../hooks/useMeals";
import { useCurrentUser, useUsers } from "../hooks/useUsers";
import { useSmartBack } from "../hooks/useSmartBack";
import { toast } from "../store/toast.store";
import { routes } from "../config/routes";
import { DetailTopbar } from "../components/detail/DetailTopbar";
import { LinkedMealCard } from "../components/detail/LinkedMealCard";
import { RideHero } from "../components/ride/RideHero";
import { LateCard } from "../components/ride/LateCard";
import { RemoveCarSheet } from "../components/ride/RemoveCarSheet";
import { needsRehoming } from "../utils/rehome";
import { RideActions } from "../components/ride/RideActions";
import { RestaurantDetailActions } from "../components/ride/RestaurantDetailActions";
import { FillInRide } from "../components/transport/FillInRide";
import { TripSheet } from "../components/trip/TripSheet";
import { useIsViewer } from "../hooks/useIsViewer";
import { DetailSkeleton } from "../components/common/Skeleton";

export function RideDetailPage() {
  const { id } = useParams<{ id: string }>();
  const goBack = useSmartBack(routes.currentTrip.tab("transport"));

  const { data: rides = [], isLoading, isError, refetch } = useRides();
  const { data: events = [] } = useCalendar();
  const { data: meals = [] } = useMeals();
  const { data: users = [] } = useUsers();


  const ride = rides.find((r) => r.id === id);
  const signup = useRideSignup(ride);
  const { data: me } = useCurrentUser();
  const deleteRide = useDeleteRide();
  const [othersOpen, setOthersOpen] = useState(false);
  const [removeOpen, setRemoveOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const viewer = useIsViewer();
  const linkedEvent = ride?.linked_event_id ? events.find((e) => e.id === ride.linked_event_id) : undefined;
  const linkedMeal = ride?.linked_meal_id ? meals.find((m) => m.id === ride.linked_meal_id) : undefined;

  const userNames = users.map((u) => u.name);
  const isRestaurant = ride?.direction === "Restaurant";

  // The event is a chip in the hero that links to it; a card saying the same again was one block too many.
  const linkedCard = linkedMeal ? <LinkedMealCard meal={linkedMeal} /> : null;

  function resolveUser(stored: string) {
    return users.find(
      (u) => u.name === stored || u.discord_username === stored || u.aliases?.includes(stored),
    );
  }

  const resolvedPassengers = ride ? new Set(ride.passengers.map((p) => resolveUser(p)?.name ?? p)) : new Set();
  const availableToJoin = userNames.filter((n) => !resolvedPassengers.has(n));

  async function onShare() {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({
          title: ride ? (isRestaurant ? `Rit naar ${linkedMeal?.meal_name ?? "restaurant"}` : `${ride.direction} · ${ride.driver}`) : undefined,
          url,
        });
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

  // An admin can change or take away anybody's ride here, a driver their own.
  async function onDelete() {
    if (!ride) return;
    if (needsRehoming(ride, users)) {
      setRemoveOpen(true);
      return;
    }
    const riding = ride.direction === "Restaurant" ? (ride.restaurant_drivers ?? []).flatMap((d) => d.passengers) : ride.passengers;
    const others = riding.filter((p) => p !== ride.driver).length;
    const lose = others === 0 ? "" : others === 1 ? " 1 persoon verliest zijn plek." : ` ${others} mensen verliezen hun plek.`;
    const ok = await askConfirm({
      title: "Rit verwijderen?",
      message: `${ride.direction === "Restaurant" ? "De hele rit met alle auto’s gaat weg." : `De rit van ${ride.driver} gaat weg.`}${lose}`,
      confirmLabel: "Verwijderen",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    try {
      await deleteRide.mutateAsync(ride.id);
      toast("success", "Rit verwijderd.");
      goBack();
    } catch (e) {
      toast("error", errorText(e, "Kon de rit niet verwijderen. Probeer het opnieuw."));
    }
  }

  if (isLoading) {
    return (
      <div>
        <DetailTopbar title="Laden…" backTo={routes.currentTrip.tab("transport")} />
        <DetailSkeleton />
      </div>
    );
  }

  if (!ride && isError && rides.length === 0) return <LoadFailed onRetry={() => void refetch()} />;

  if (!ride) {
    return (
      <div className="flex min-h-[50dvh] flex-col items-center justify-center gap-3 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-sunken text-ink-3">
          <Car size={22} />
        </span>
        <p className="text-sm font-semibold text-ink">Rit niet gevonden</p>
        <button onClick={goBack} className="text-xs font-semibold text-brand-text hover:underline">Terug</button>
      </div>
    );
  }

  const isPT = ride.is_public_transport;
  // The one ride to an activity holds everybody's cars: only an admin takes that away.
  const mayChange = !viewer && (!!me?.is_admin || (!isRestaurant && signup.isDriver));
  const departed = ["recent", "past"].includes(getRideStatus(ride.departure_time).status);

  return (
    <div>
      <DetailTopbar
        title="Rit"
        plainTitle
        backTo={routes.currentTrip.tab("transport")}
        onShare={onShare}
        actions={mayChange && (
          <>
          {!isRestaurant && !isPT && !departed && (
            <button type="button" className="icon-btn" aria-label="Rit wijzigen" onClick={() => setEditOpen(true)}>
              <Pencil size={16} />
            </button>
          )}
          <button type="button" className="icon-btn text-bad" aria-label="Rit verwijderen" disabled={deleteRide.isPending} onClick={onDelete}>
            <Trash2 size={16} />
          </button>
          </>
        )}
      />
      <div className="mx-auto max-w-3xl space-y-5">
        <RideHero
          ride={ride}
          linkedEvent={linkedEvent}
          linkedMeal={linkedMeal}
          users={users}
          signup={isRestaurant ? undefined : signup}
          onOthersClick={() => setOthersOpen(true)}
        />

        <LateCard ride={ride} />

        {isRestaurant ? (
          <>
            <RestaurantDetailActions ride={ride} userNames={userNames} users={users} linkedMeal={linkedMeal} />
            {linkedCard}
          </>
        ) : (
          // The linked activity is one line, the map is 240 px: it goes first, so it is not pushed below the fold.
          <>
            {linkedCard}
            <RideActions ride={ride} />
          </>
        )}
      </div>

      <TripSheet open={editOpen} onClose={() => setEditOpen(false)} title="Rit wijzigen" dirty={editDirty}>
        {editOpen && <FillInRide ride={ride} onDirty={setEditDirty} onDone={() => setEditOpen(false)} />}
      </TripSheet>
      <RemoveCarSheet rides={[ride]} open={removeOpen} onClose={() => setRemoveOpen(false)} onRemoved={goBack} />

      {!isRestaurant && (
        <SomeoneElseSheet
          open={othersOpen}
          onClose={() => setOthersOpen(false)}
          title="Voor iemand anders"
          subtitle={departed ? "Vertrokken: alleen uitstappen kan nog" : isPT ? undefined : `${ride.seats_left} ${ride.seats_left === 1 ? "plek" : "plekken"} vrij`}
          pending={signup.pending}
          add={ride.is_full || departed ? undefined : {
            title: "Instappen",
            options: availableToJoin,
            max: isPT ? undefined : ride.seats_left,
            run: signup.addOthers,
            label: (n) => (n.length === 1 ? `${n[0]} stapt in` : `${n.length} personen stappen in`),
          }}
          remove={{
            title: "Uitstappen",
            options: isPT ? ride.passengers : ride.passengers.filter((p) => p !== ride.driver),
            run: signup.removeOthers,
            label: (n) => `${whoText(n)} uitstappen`,
          }}
        />
      )}
    </div>
  );
}
