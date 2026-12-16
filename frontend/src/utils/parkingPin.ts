import L from "leaflet";

/** The pin of a parked car: a blue "P" like the road sign, one per car. `faded` for one that has left again. */
export function parkingPinIcon(faded = false): L.DivIcon {
  const disc = `<div style="width:40px;height:40px;border-radius:9999px;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35);background:#1d4ed8;color:#fff;display:flex;align-items:center;justify-content:center;font:800 20px/1 Poppins,system-ui,sans-serif${faded ? ";opacity:.45" : ""}">P</div>`;
  return L.divIcon({
    className: "crew-pin",
    html: disc,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
    popupAnchor: [0, -22],
  });
}
