import { ExternalLink, Navigation } from "lucide-react";
import { CarLabel } from "../common/CarLabel";
import { ParkedCarLink } from "./ParkedCarLink";
import { Link } from "react-router-dom";
import { routes } from "../../config/routes";
import { todayKey } from "../../utils/date";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useMyNames, useUsers } from "../../hooks/useUsers";
import { useParkedCar } from "../../hooks/useParkedCar";
import { findUser } from "../../utils/people";
import { buildEmbedUrl, buildMapsOpenUrl } from "../../utils/maps";
import type { Ride } from "../../types";

interface RideActionsProps {
  ride: Ride;
}

export function RideActions({ ride }: RideActionsProps) {
  const { data: users = [] } = useUsers();
  const viewer = useIsViewer();
  const { isMine } = useMyNames();
  const parkedSpot = useParkedCar(ride);
  const driver = ride.is_public_transport ? undefined : findUser(users, ride.driver);
  const hasCar = !!(driver?.car_description || driver?.car_color);
  // On the day itself whoever is in the car can say where it stands.
  const canPark = !viewer && !ride.is_public_transport && !parkedSpot && ride.departure_time.slice(0, 10) === todayKey() && [ride.driver, ...ride.passengers].some(isMine);
  const isInbound = ride.direction === "Inbound";
  const fromLabel = ride.start_location;
  const toLabel   = ride.end_location || (isInbound ? "Con locatie" : "Bestemming");
  const embedUrl  = buildEmbedUrl(fromLabel, toLabel !== fromLabel ? toLabel : undefined);
  const openUrl   = ride.end_location
    ? `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(fromLabel)}&destination=${encodeURIComponent(toLabel)}`
    : buildMapsOpenUrl("", fromLabel);

  // The cards sit straight in the page's column, spaced like every other block of it. The route is in the hero.
  return (
    <>
      <div className="card-surface overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2">
          <h2 className="section-label">Route</h2>
          <a
            href={openUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-soft btn-compact shrink-0 px-3"
          >
            <Navigation size={12} />
            Route openen
            <ExternalLink size={12} />
          </a>
        </div>

        {/* Embedded map */}
        <iframe
          title="Route kaart"
          src={embedUrl}
          className="block h-[240px] w-full border-0"
          referrerPolicy="no-referrer-when-downgrade"
          loading="lazy"
        />
      </div>

      {/* ── The car: what it is, where it is parked and the driver's parking note, in one card ── */}
      {(hasCar || parkedSpot || ride.parking_info || canPark) && (
        <div className="card-surface space-y-2 px-4 py-4">
          <h2 className="section-label mb-0.5">Auto en parkeren</h2>
          {hasCar && <CarLabel description={driver?.car_description} color={driver?.car_color} className="text-sm text-ink-2" />}
          {canPark && <Link to={routes.crew} state={{ action: "parking" }} className="btn-soft w-full px-3">Parkeerplek opslaan</Link>}
          {parkedSpot && <div><ParkedCarLink spot={parkedSpot} className="text-sm" /></div>}
          {ride.parking_info && <p className="whitespace-pre-wrap text-sm leading-relaxed text-ink-2">{ride.parking_info}</p>}
        </div>
      )}
    </>
  );
}
