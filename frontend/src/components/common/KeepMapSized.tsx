import { useEffect } from "react";
import { useMap } from "react-leaflet";

/** Tells a Leaflet map when its box changed size (a sheet opened, the phone turned), or it keeps drawing for the old one. */
export function KeepMapSized() {
  const map = useMap();
  useEffect(() => {
    const ro = new ResizeObserver(() => map.invalidateSize());
    ro.observe(map.getContainer());
    return () => ro.disconnect();
  }, [map]);
  return null;
}
