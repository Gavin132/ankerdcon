import { useState } from "react";
import { Car } from "lucide-react";
import { Button } from "../common/Button";
import { postCarCall } from "../../services/ticketPolls.service";
import { toast } from "../../store/toast.store";

const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

/** Admins: asks in Discord who brings a car. A press on a seats button there registers that member's car. */
export function AskCarsInDiscord({ tripId }: { tripId: string }) {
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function post() {
    setBusy(true);
    try {
      await postCarCall(tripId);
      toast("success", "Het bericht staat in Discord.");
      setConfirming(false);
    } catch (e) {
      toast("error", errorText(e, "Posten in Discord is niet gelukt. Probeer opnieuw."));
    } finally {
      setBusy(false);
    }
  }

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="btn-secondary w-full">
        <Car size={16} /> Vraag in Discord wie een auto meeneemt
      </button>
    );
  }
  return (
    <div className="card-surface space-y-3 p-4">
      <p className="text-[13px] text-ink-2">
        Er komt een bericht in het Discord-kanaal met een knop per aantal plekken (2 tot 7). Wie erop drukt, krijgt een
        auto heen en terug, zonder tijd.
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => setConfirming(false)}>Annuleren</Button>
        <Button size="sm" className="flex-1" onClick={post} loading={busy}>Plaats in Discord</Button>
      </div>
    </div>
  );
}
