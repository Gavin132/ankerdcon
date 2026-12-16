import { forwardRef, useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import { Trash2 } from "lucide-react";
import { useThemeStore } from "../../../store/theme.store";
import { parkingPinIcon } from "../../../utils/parkingPin";

export interface ParkingMarker {
  id: string;
  driver: string;
  /** The trip it belongs to, in words. */
  trip: string;
  lat: number;
  lng: number;
  /** The car has left again: members no longer see this pin. */
  gone: boolean;
}

interface Props {
  spots: ParkingMarker[];
  onMove: (id: string, lat: number, lng: number) => void;
  onDelete: (id: string) => void;
}

// The middle of the Netherlands, when there is nothing on the map yet.
const NETHERLANDS: [number, number] = [52.1, 5.3];

/** Zooms to the pins when the set of them changes, never while one is only being dragged. */
function FitTo({ points, signature }: { points: [number, number][]; signature: string }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView(points[0], 15);
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 15 });
    // Only when pins appear or go: the points move while dragging.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, map]);
  return null;
}

/** Leaflet measures its container once; this re-measures whenever it changes size. */
function KeepSized() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}

/** Every saved parking spot on one map: drag a pin to move it, open it to clear it. */
export const ParkingAdminMap = forwardRef<L.Map, Props>(function ParkingAdminMap({ spots, onMove, onDelete }, ref) {
  const isDark = useThemeStore((s) => s.isDark);
  const points = useMemo<[number, number][]>(() => spots.map((s) => [s.lat, s.lng]), [spots]);
  const signature = spots.map((s) => s.id).sort().join(",");
  const moved = useRef(onMove);
  moved.current = onMove;
  const icons = useMemo(() => ({ here: parkingPinIcon(), gone: parkingPinIcon(true) }), []);

  return (
    <div className={`isolate h-[360px] w-full overflow-hidden rounded-2xl border-1.5 border-line sm:h-[480px] ${isDark ? "crew-map-dark" : ""}`}>
      <MapContainer ref={ref} center={points[0] ?? NETHERLANDS} zoom={points.length ? 14 : 7} className="h-full w-full bg-sunken" attributionControl>
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
        />
        <KeepSized />
        <FitTo points={points} signature={signature} />
        {spots.map((s) => (
          <Marker
            key={s.id}
            position={[s.lat, s.lng]}
            icon={s.gone ? icons.gone : icons.here}
            draggable
            eventHandlers={{ dragend: (e) => { const p = (e.target as L.Marker).getLatLng(); moved.current(s.id, p.lat, p.lng); } }}
          >
            <Popup closeButton={false}>
              <div className="min-w-[170px] space-y-1.5 text-[13px] leading-snug">
                <p className="font-semibold">Auto van {s.driver}</p>
                <p className="text-ink-3">{s.trip}{s.gone ? " · weggereden" : ""}</p>
                <button type="button" className="inline-flex items-center gap-1.5 py-1 font-semibold text-bad hover:underline" onClick={() => onDelete(s.id)}>
                  <Trash2 size={13} /> Parkeerplek wissen
                </button>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>
    </div>
  );
});
