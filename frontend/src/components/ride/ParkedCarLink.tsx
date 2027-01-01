import { ExternalLink, ParkingCircle } from "lucide-react";
import { pingMapUrl } from "../../utils/locationPing";
import type { ParkingSpot } from "../../types";

/** "The car is parked here", one tap to the map. */
export function ParkedCarLink({ spot, className = "" }: { spot: ParkingSpot; className?: string }) {
  return (
    <a
      href={pingMapUrl(spot.lat, spot.lng)}
      target="_blank"
      rel="noopener noreferrer"
      className={`hit-area inline-flex items-center gap-1.5 font-semibold text-brand-text hover:underline ${className}`}
    >
      <ParkingCircle size={16} className="shrink-0" />
      Geparkeerd op de kaart
      <ExternalLink size={12} className="shrink-0" />
    </a>
  );
}
