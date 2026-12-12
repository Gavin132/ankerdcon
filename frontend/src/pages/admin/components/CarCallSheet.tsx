import { useMemo, useState } from "react";
import { Car } from "lucide-react";
import { TripSheet } from "../../../components/trip/TripSheet";
import { SheetSection } from "../../../components/trip/SheetSection";
import { Button } from "../../../components/common/Button";
import { useCalendar } from "../../../hooks/useCalendar";
import { postCarCall } from "../../../services/ticketPolls.service";
import { buildTrips, isTripOver } from "../../../utils/trips";
import { toast } from "../../../store/toast.store";
import { FS, L } from "../styles";

/** Admins: pick a trip and post the "who brings a car?" message in Discord (buttons for 2 to 7 seats). */
export function CarCallSheet({ open, onClose, tripId: fixedTripId }: { open: boolean; onClose: () => void; /** The trip is known: no picker. */ tripId?: string }) {
  const { data: events = [] } = useCalendar();
  const trips = useMemo(() => buildTrips(events).filter((t) => !isTripOver(t)), [events]);
  const [tripId, setTripId] = useState("");
  const [busy, setBusy] = useState(false);
  const chosen = fixedTripId ?? (tripId || trips[0]?.id || "");

  async function post() {
    setBusy(true);
    try {
      await postCarCall(chosen);
      toast("success", "Het bericht staat in Discord.");
      onClose();
    } catch (e) {
      toast("error", e instanceof Error && e.message ? e.message : "Posten in Discord is niet gelukt. Probeer opnieuw.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <TripSheet
      open={open}
      onClose={onClose}
      title="Auto's vragen in Discord"
      subtitle="Wie neemt een auto mee?"
      footer={
        <Button className="w-full" onClick={post} loading={busy} disabled={!chosen}>
          <Car size={16} /> Plaats in Discord
        </Button>
      }
    >
      <SheetSection className="space-y-4">
        {fixedTripId ? null : trips.length === 0 ? (
          <p className="text-sm text-ink-3">Er is geen aankomend evenement om naar te vragen.</p>
        ) : (
          <div>
            <label className={L} htmlFor="car-call-trip">Evenement</label>
            <select id="car-call-trip" className={FS} value={chosen} onChange={(e) => setTripId(e.target.value)}>
              {trips.map((t) => <option key={t.id} value={t.id}>{t.title} · {t.dateRange}</option>)}
            </select>
          </div>
        )}
        <p className="text-[13px] text-ink-2">
          Er komt een bericht in het Discord-kanaal met een knop per aantal plekken (2 tot 7). Wie erop drukt, krijgt een
          auto heen en terug, zonder tijd.
        </p>
      </SheetSection>
    </TripSheet>
  );
}
