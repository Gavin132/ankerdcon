import { useMemo, useRef, useState } from "react";
import type L from "leaflet";
import { MapPin, ParkingCircle, Trash2 } from "lucide-react";
import { AdminPage } from "./components/AdminPage";
import { AdminPageHeader } from "./components/AdminPageHeader";
import { ParkingAdminMap, type ParkingMarker } from "./components/ParkingAdminMap";
import { EmptyState } from "../../components/common/EmptyState";
import { useCalendar } from "../../hooks/useCalendar";
import { useRides } from "../../hooks/useRides";
import { useAdminParking, useDeleteParkingSpot, useMoveParkingSpot } from "../../hooks/useAdmin";
import { askConfirm } from "../../store/confirm.store";
import { getNow } from "../../store/time.store";
import { toast } from "../../store/toast.store";
import { buildTrips, type Trip } from "../../utils/trips";
import { carHasLeft, latestOutbound } from "../../utils/parkedCar";
import { countOf, formatDateTime } from "../../utils/format";

/** Every parking spot members saved, on one map, to move or clear: of all events, or of one inside its page (`trip`). */
export function AdminParkingPage({ trip: only }: { trip?: Trip }) {
  const { data: spots = [], isLoading } = useAdminParking();
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const move = useMoveParkingSpot();
  const remove = useDeleteParkingSpot();
  const map = useRef<L.Map>(null);
  const [picked, setTripId] = useState("");
  const tripId = only?.id ?? picked;

  const trips = useMemo(() => buildTrips(events), [events]);
  const tripTitle = (id: string) => trips.find((t) => t.id === id)?.title ?? "Evenement niet meer bekend";

  const rows = useMemo<(ParkingMarker & { placedBy: string; at?: string })[]>(() => {
    const now = getNow().getTime();
    return spots
      .filter((s) => !tripId || s.trip_id === tripId)
      .map((s) => {
        const trip = trips.find((t) => t.id === s.trip_id);
        const own = trip ? rides.filter((r) => trip.eventIds.includes(r.linked_event_id ?? "")) : rides;
        return {
          id: s.id,
          driver: s.driver,
          trip: tripTitle(s.trip_id),
          lat: s.lat,
          lng: s.lng,
          gone: carHasLeft(latestOutbound(own, s.driver), now),
          placedBy: s.placed_by,
          at: s.created_at,
        };
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spots, trips, rides, tripId]);

  // Only trips that have a spot are worth choosing.
  const tripsWithSpots = trips.filter((t) => spots.some((s) => s.trip_id === t.id));

  const onMove = (id: string, lat: number, lng: number) =>
    move.mutate({ id, lat, lng }, { onError: () => toast("error", "Kon de parkeerplek niet verplaatsen. Probeer opnieuw.") });

  async function onDelete(id: string) {
    const spot = rows.find((r) => r.id === id);
    const ok = await askConfirm({
      title: "Parkeerplek wissen?",
      message: `De plek van de auto van ${spot?.driver ?? "deze bestuurder"} verdwijnt voor iedereen. De bestuurder of een meerijder kan hem opnieuw opslaan.`,
      confirmLabel: "Wissen",
      cancelLabel: "Annuleren",
      destructive: true,
    });
    if (!ok) return;
    remove.mutate(id, { onError: () => toast("error", "Kon de parkeerplek niet wissen. Probeer opnieuw.") });
  }

  return (
    <AdminPage embedded={!!only}>
      <AdminPageHeader
        embedded={!!only}
        title="Parkeerplekken"
        subtitle="Elke parkeerplek die leden hebben opgeslagen. Sleep een pin om hem te verplaatsen, of open hem om hem te wissen. Vervaagde pinnen zijn weggereden: leden zien ze niet meer."
      />

      {!only && spots.length > 0 && tripsWithSpots.length > 1 && (
        <select className="input-field sm:max-w-sm" value={tripId} onChange={(e) => setTripId(e.target.value)} aria-label="Evenement">
          <option value="">Alle evenementen</option>
          {tripsWithSpots.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      )}

      {!isLoading && rows.length === 0 ? (
        <EmptyState icon={<ParkingCircle size={22} />} title="Geen parkeerplekken" description="Zodra een lid de parkeerplek van een auto opslaat, staat die hier." />
      ) : (
        <>
          <ParkingAdminMap ref={map} spots={rows} onMove={onMove} onDelete={onDelete} />
          <p className="text-xs text-ink-3">{countOf(rows.length, "parkeerplek", "parkeerplekken")}. Leden zien alleen de plekken van auto's waar ze zelf in zitten.</p>

          <ul className="divide-y divide-line overflow-hidden rounded-2xl border-1.5 border-line bg-surface">
            {rows.map((r) => (
              <li key={r.id} className="flex items-center gap-2 px-4 py-2.5">
                <button
                  type="button"
                  className="hit-area flex min-w-0 flex-1 flex-col text-left"
                  onClick={() => map.current?.flyTo([r.lat, r.lng], 17)}
                >
                  <span className="truncate text-sm font-semibold text-ink">Auto van {r.driver}</span>
                  {/* When it was saved comes first: that tells whether it can still be right. */}
                  <span className="break-words text-xs text-ink-3">
                    {r.at ? `${formatDateTime(r.at)} · ` : ""}{r.gone ? "weggereden · " : ""}{r.trip} · gezet door {r.placedBy}
                  </span>
                </button>
                <MapPin size={14} className="shrink-0 text-ink-3" aria-hidden />
                <button type="button" className="icon-btn text-bad" aria-label={`Parkeerplek van ${r.driver} wissen`} onClick={() => onDelete(r.id)}>
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </AdminPage>
  );
}
