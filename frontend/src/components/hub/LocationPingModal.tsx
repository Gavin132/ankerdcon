import { useEffect, useState } from "react";
import { Check, Crosshair } from "lucide-react";
import { TripSheet } from "../trip/TripSheet";
import { SheetSection } from "../trip/SheetSection";
import { OptionalMark } from "../common/OptionalMark";
import { Button } from "../common/Button";
import { NamePicker } from "../common/NamePicker";
import { useCurrentUser, usePingLocation, useActingPermissions } from "../../hooks/useUsers";
import { toast } from "../../store/toast.store";

const ZONES = ["Bij het evenement", "Hotel", "Onderweg", "Ergens anders", "Thuis"] as const;

interface Coords {
  lat: number;
  lng: number;
  accuracy: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  userNames: string[];
}

/**
 * Tell the group where you are: tap "Mijn locatie gebruiken" for a GPS pin (the
 * browser asks permission once), add a note, and it shows on Crew and profiles
 * for a couple of hours. The browser only gives a location while the app is
 * open, so this is a ping, not live tracking.
 */
export function LocationPingModal({ open, onClose, userNames }: Props) {
  const { data: me } = useCurrentUser();
  const { actable } = useActingPermissions();
  const pingMutation = usePingLocation();

  const [name, setName] = useState("");
  const [zone, setZone] = useState<string>(ZONES[0]);
  // Sharing for someone else is rare, so the name picker waits behind a link.
  const [forOther, setForOther] = useState(false);
  const [text, setText] = useState("");
  const [coords, setCoords] = useState<Coords | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState("");

  // Start fresh every time the sheet opens.
  useEffect(() => {
    if (!open) return;
    setZone(ZONES[0]);
    setForOther(false);
    setText("");
    setCoords(null);
    setLocating(false);
    setGeoError("");
    setName(me?.name ?? "");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The current user may finish loading after the sheet opened.
  useEffect(() => {
    if (open && !name && me?.name) setName(me.name);
  }, [open, name, me?.name]);

  // A GPS pin is only ever attached to your own ping.
  const isMe = !!me && name === me.name;

  function locate() {
    if (!("geolocation" in navigator)) {
      setGeoError("Deze browser kan je locatie niet bepalen.");
      return;
    }
    setLocating(true);
    setGeoError("");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setCoords({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy });
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setGeoError(
          err.code === err.PERMISSION_DENIED
            ? "Geen toegang tot je locatie. Sta locatie toe voor deze site in je browserinstellingen."
            : err.code === err.TIMEOUT
              ? "Je locatie bepalen duurde te lang. Probeer het opnieuw."
              : "Kon je locatie niet bepalen.",
        );
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  }

  const hasPin = !!coords && isMe;
  // "Hotel" says enough by itself; "Ergens anders" says nothing without the place.
  const needsText = zone === "Ergens anders" && !hasPin;
  // Pressed too early: only then does the form say what is missing.
  const [tried, setTried] = useState(false);
  useEffect(() => setTried(false), [open]);
  const canSubmit = !!name && (!needsText || text.trim().length > 0);

  async function submit() {
    if (!canSubmit) {
      setTried(true);
      document.getElementById("ping-text")?.focus();
      return;
    }
    try {
      await pingMutation.mutateAsync({
        user_name: name,
        zone,
        text: text.trim(),
        ...(hasPin ? { lat: coords!.lat, lng: coords!.lng, accuracy: coords!.accuracy } : {}),
      });
      toast("success", "Gedeeld met de groep");
      onClose();
    } catch {
      toast("error", "Je locatie kon niet worden gedeeld. Probeer het opnieuw.");
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      title="Deel waar je bent"
      subtitle="De groep ziet het 2 uur lang op Crew"
      footer={
        <Button onClick={submit} loading={pingMutation.isPending} className="w-full">Delen</Button>
      }
    >
      <>
        <SheetSection className="space-y-4">
        {isMe && (
          <div>
            <p className="field-label">Jouw positie</p>
            {coords ? (
              <div className="flex items-center gap-3 notice-ok px-3.5 py-3">
                <Check size={16} className="shrink-0 text-ok" />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="text-[13px] font-semibold text-ok">Locatie gevonden</p>
                  <p className="font-mono text-[12px] text-ok">±{Math.round(coords.accuracy)} m</p>
                </div>
                <button type="button" onClick={locate} className="shrink-0 text-xs font-semibold text-brand-text hover:underline">
                  Opnieuw
                </button>
              </div>
            ) : (
              <Button type="button" variant="soft" onClick={locate} loading={locating} className="w-full">
                <Crosshair size={16} />
                Mijn locatie gebruiken
              </Button>
            )}
            {geoError && <p className="mt-2 text-xs text-bad">{geoError}</p>}
          </div>
        )}

        <div>
          <p className="field-label">Waar ongeveer</p>
          <div className="flex flex-wrap gap-1.5">
            {ZONES.map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => setZone(z)}
                aria-pressed={zone === z}
                className={`chip ${zone === z ? "chip-on" : "chip-off"}`}
              >
                {z}
              </button>
            ))}
          </div>
        </div>
        </SheetSection>

        <SheetSection className="space-y-4">
        <div>
          <label htmlFor="ping-text" className="field-label">
            Details {!needsText && <OptionalMark />}
          </label>
          <input
            id="ping-text"
            className={`input-field ${tried && needsText && !text.trim() ? "input-invalid" : ""}`}
            placeholder="Bijv. Hal B, ingang links"
            maxLength={120}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          {tried && !canSubmit && <p className="field-error" role="alert">{name ? "Schrijf waar je bent, of gebruik je locatie." : "Kies voor wie je dit deelt."}</p>}
        </div>

        {forOther ? (
          <div>
            <p className="field-label">Voor wie</p>
            <NamePicker
              options={actable(userNames)}
              value={name}
              onChange={(v) => {
                setName(v);
                setCoords(null);
                setGeoError("");
              }}
              color="sky"
            />
          </div>
        ) : (
          actable(userNames).length > 1 && (
            <button type="button" onClick={() => setForOther(true)} className="hit-area text-[13px] font-semibold text-brand-text hover:underline">
              Voor iemand anders delen
            </button>
          )
        )}
        </SheetSection>
      </>
    </TripSheet>
  );
}
