import { errorText } from "../../utils/errorText";
import { useMemo, useRef, useState } from "react";
import type L from "leaflet";
import { ParkingCircle } from "lucide-react";
import { AdminPage } from "./components/AdminPage";
import { AdminHead } from "./components/AdminHead";
import { AdminPick, AdminRows } from "./components/AdminRows";
import { SheetRow, SheetRows } from "../../components/trip/SheetRow";
import { SheetDanger } from "../../components/trip/SheetDanger";
import { TripSheet } from "../../components/trip/TripSheet";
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
import { formatDateTime } from "../../utils/format";

/** Every parking spot members saved, on one map, to move or clear: of all events, or of one inside its page (`trip`). */
export function AdminParkingPage({ trip: only }: { trip?: Trip }) {
  const { data: spots = [], isLoading } = useAdminParking();
  const { data: events = [] } = useCalendar();
  const { data: rides = [] } = useRides();
  const move = useMoveParkingSpot();
  const remove = useDeleteParkingSpot();
  const map = useRef<L.Map>(null);
  const mapBox = useRef<HTMLDivElement>(null);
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
    move.mutate({ id, lat, lng }, { onError: (e) => toast("error", errorText(e, "Kon de parkeerplek niet verplaatsen. Probeer opnieuw.")) });

  /** The spot whose sheet is open. */
  const [openId, setOpenId] = useState<string | null>(null);
  // Kept apart, so the sheet still has its text while it slides away.
  const [sheetOpen, setSheetOpen] = useState(false);
  const opened = rows.find((r) => r.id === openId);

  function showOnMap(at: ParkingMarker) {
    setSheetOpen(false);
    mapBox.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    map.current?.flyTo([at.lat, at.lng], 17);
  }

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
    setSheetOpen(false);
    remove.mutate(id, { onError: (e) => toast("error", errorText(e, "Kon de parkeerplek niet wissen. Probeer opnieuw.")) });
  }

  return (
    <AdminPage embedded={!!only}>
      {!only && <AdminHead title="Parkeerplekken" />}

      {!only && spots.length > 0 && tripsWithSpots.length > 1 && (
        <AdminPick label="Evenement" value={tripId} onChange={setTripId} options={[{ value: "", label: "Alle evenementen" }, ...tripsWithSpots.map((t) => ({ value: t.id, label: t.title }))]} />
      )}

      {!isLoading && rows.length === 0 ? (
        <EmptyState icon={<ParkingCircle size={22} />} title="Geen parkeerplekken" description="Zodra een lid de parkeerplek van een auto opslaat, staat die hier." />
      ) : (
        <>
          <div ref={mapBox}><ParkingAdminMap ref={map} spots={rows} onMove={onMove} onDelete={onDelete} /></div>
          <p className="text-[13px] text-ink-2">Sleep een pin om de plek te verplaatsen. Weggereden auto's zijn vervaagd.</p>
          <AdminRows>
            {rows.map((r) => (
              <SheetRow
                key={r.id}
                title={`Auto van ${r.driver}`}
                // When it was saved comes first: that tells whether it can still be right.
                sub={[r.at && formatDateTime(r.at), only ? null : r.trip, `gezet door ${r.placedBy}`].filter(Boolean).join(" · ")}
                right={r.gone ? "weg" : undefined}
                onClick={() => { setOpenId(r.id); setSheetOpen(true); }}
              />
            ))}
          </AdminRows>
        </>
      )}

      <TripSheet open={sheetOpen && !!opened} onClose={() => setSheetOpen(false)} title={opened ? `Auto van ${opened.driver}` : ""} subtitle={opened && !only ? opened.trip : undefined}>
        {opened && (
          <div className="space-y-6">
            <SheetRows label="Parkeerplek">
              {opened.at && <SheetRow title="Opgeslagen" right={formatDateTime(opened.at)} />}
              <SheetRow title="Gezet door" right={opened.placedBy} />
              <SheetRow title="Op de kaart bekijken" onClick={() => showOnMap(opened)} />
            </SheetRows>
            <SheetDanger direct label="Parkeerplek wissen" title="" message="" disabled={remove.isPending} onConfirm={() => void onDelete(opened.id)} />
          </div>
        )}
      </TripSheet>
    </AdminPage>
  );
}
