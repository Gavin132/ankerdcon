import { useEffect, useState } from "react";
import { Ticket, WifiOff } from "lucide-react";
import { StatusScreen } from "./StatusScreen";
import { TicketViewer } from "../trip/TicketViewer";
import { useLocalTicketsStore } from "../../store/localTickets.store";

/**
 * Shown when the signed-in user's profile can't be loaded (backend down, a 5xx,
 * no reception). The app isn't rendered underneath: its own current-user
 * queries would refetch on mount, flip the query back to loading, unmount the
 * app again and loop forever.
 */
export function ServerUnreachable({ onRetry }: { onRetry: () => void }) {
  // A ticket saved on this phone needs no server: at a gate without reception it is the one thing you still need.
  const items = useLocalTicketsStore((s) => s.items);
  const hydrate = useLocalTicketsStore((s) => s.hydrate);
  const [viewing, setViewing] = useState(false);
  useEffect(() => {
    void hydrate();
  }, [hydrate]);
  const pictures = items.filter((t) => t.contentType.startsWith("image/")).sort((a, b) => b.createdAt - a.createdAt);

  return (
    <>
      <StatusScreen
        mark={{ icon: <WifiOff size={24} />, tone: "warn" }}
        title="Kan de server niet bereiken"
        statusLink
        actions={
          <>
            <button type="button" onClick={onRetry} className="btn-primary px-5">
              Opnieuw proberen
            </button>
            {pictures.length > 0 && (
              <button type="button" onClick={() => setViewing(true)} className="btn-soft px-5">
                <Ticket size={16} />
                Mijn ticket tonen
              </button>
            )}
          </>
        }
      >
        <p>Controleer je verbinding of probeer het zo nog eens.</p>
        {pictures.length > 0 && <p>Je ticket staat op dit toestel, dat kun je ook zonder internet laten zien.</p>}
      </StatusScreen>
      {viewing && <TicketViewer tickets={pictures} startId={pictures[0].id} onClose={() => setViewing(false)} />}
    </>
  );
}
