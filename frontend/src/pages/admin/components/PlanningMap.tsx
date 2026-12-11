import { forwardRef, useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { MapContainer, Marker, Popup, TileLayer, useMap } from "react-leaflet";
import { useThemeStore } from "../../../store/theme.store";

export interface PlanCar {
  rideId: string;
  /** What the pin says: the driver and the seats. */
  label: string;
  seats: number;
  lat: number;
  lng: number;
}

interface Props {
  venue: { lat: number; lng: number; label: string } | null;
  cars: PlanCar[];
  onMove: (rideId: string, lat: number, lng: number) => void;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
// The middle of the Netherlands, when the trip has no place and no car is on the map yet.
const NETHERLANDS: [number, number] = [52.1, 5.3];

function carIcon(label: string, seats: number): L.DivIcon {
  const html = `<div class="flex h-9 w-max -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-surface bg-selected px-3 text-[13px] font-bold text-selected-on">🚗 ${escapeHtml(label)} · ${seats}</div>`;
  return L.divIcon({ className: "crew-pin", html, iconSize: [0, 0], iconAnchor: [0, 0] });
}

const venueIcon = L.divIcon({
  className: "crew-pin",
  html: `<div class="flex h-9 w-9 items-center justify-center rounded-full border-2 border-surface bg-brand-text text-[18px]">🎫</div>`,
  iconSize: [36, 36],
  iconAnchor: [18, 18],
});

/** Zooms to the venue and the cars when the set of cars changes, never while one is only being dragged. */
function FitTo({ points, signature }: { points: [number, number][]; signature: string }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView(points[0], 12);
    else map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 14 });
    // Only when the cars appear or go: the points move while dragging.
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

/** The map the admins put the cars on: drag a car to where it starts from. Only for their own overview. */
export const PlanningMap = forwardRef<L.Map, Props>(function PlanningMap({ venue, cars, onMove }, ref) {
  const isDark = useThemeStore((s) => s.isDark);
  const points = useMemo<[number, number][]>(
    () => [...(venue ? [[venue.lat, venue.lng] as [number, number]] : []), ...cars.map((c) => [c.lat, c.lng] as [number, number])],
    [venue, cars],
  );
  const signature = `${venue ? "v" : ""}|${cars.map((c) => c.rideId).sort().join(",")}`;
  const moved = useRef(onMove);
  moved.current = onMove;

  return (
    <div className={`isolate h-[320px] w-full overflow-hidden rounded-2xl border-1.5 border-line sm:h-[440px] ${isDark ? "crew-map-dark" : ""}`}>
      <MapContainer ref={ref} center={points[0] ?? NETHERLANDS} zoom={points.length ? 12 : 7} className="h-full w-full bg-sunken" attributionControl>
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          maxZoom={19}
        />
        <KeepSized />
        <FitTo points={points} signature={signature} />
        {venue && (
          <Marker position={[venue.lat, venue.lng]} icon={venueIcon}>
            <Popup>{venue.label}</Popup>
          </Marker>
        )}
        {cars.map((c) => (
          <CarMarker key={c.rideId} car={c} onMove={(lat, lng) => moved.current(c.rideId, lat, lng)} />
        ))}
      </MapContainer>
    </div>
  );
});

function CarMarker({ car, onMove }: { car: PlanCar; onMove: (lat: number, lng: number) => void }) {
  const icon = useMemo(() => carIcon(car.label, car.seats), [car.label, car.seats]);
  return (
    <Marker
      position={[car.lat, car.lng]}
      icon={icon}
      draggable
      eventHandlers={{ dragend: (e) => { const p = (e.target as L.Marker).getLatLng(); onMove(p.lat, p.lng); } }}
    />
  );
}
