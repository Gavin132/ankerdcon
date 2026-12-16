import { WifiOff } from "lucide-react";
import { EmptyState } from "./EmptyState";

/**
 * A page whose data did not arrive. Without this the page looked the same as "there is nothing": an empty
 * Agenda, "Evenement niet gevonden". Shown only when there is nothing to show at all (the offline copy of an earlier
 * visit is always preferred).
 */
export function LoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyState
      icon={<WifiOff size={22} />}
      title="Laden mislukt"
      description="Controleer je verbinding en probeer het nog eens."
      action={
        <button type="button" onClick={onRetry} className="btn-soft px-4">
          Opnieuw proberen
        </button>
      }
    />
  );
}
