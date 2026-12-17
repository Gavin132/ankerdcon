import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useBackClose } from "../../hooks/useBackClose";
import { useWakeLock } from "../../hooks/useWakeLock";
import type { LocalTicket } from "../../utils/localTickets";

const CONTROL = "flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-hero-ink/15 text-hero-ink";

/** A saved ticket picture over the whole screen, which stays on: for the queue and the scanner at the entrance. */
export function TicketViewer({ tickets, startId, onClose }: { tickets: LocalTicket[]; startId: string; onClose: () => void }) {
  const [index, setIndex] = useState(() => Math.max(0, tickets.findIndex((t) => t.id === startId)));
  const ticket = tickets[Math.min(index, tickets.length - 1)];
  // Made while rendering, so the picture is never a link that was already revoked for the ticket before it.
  const url = useMemo(() => (ticket ? URL.createObjectURL(ticket.blob) : undefined), [ticket]);
  useBackClose(true, onClose);
  useWakeLock(true);

  useEffect(() => {
    if (!url) return;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  if (!ticket) return null;
  const step = (by: number) => setIndex((i) => (i + by + tickets.length) % tickets.length);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ticket"
      className="fixed inset-0 z-[650] flex flex-col bg-hero px-3"
      style={{ paddingTop: "calc(env(safe-area-inset-top, 0px) + 12px)", paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 12px)" }}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 truncate text-[13px] font-semibold text-hero-ink">{ticket.fileName || "Ticket"}</p>
        <button type="button" onClick={() => window.history.back()} aria-label="Sluiten" className={CONTROL}>
          <X size={20} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center py-3">
        {url && <img src={url} alt="Je ticket" className="max-h-full max-w-full rounded-lg object-contain" />}
      </div>
      {tickets.length > 1 && (
        <div className="flex items-center justify-center gap-4 pb-2">
          <button type="button" onClick={() => step(-1)} aria-label="Vorige ticket" className={CONTROL}>
            <ChevronLeft size={20} />
          </button>
          <span className="font-mono text-sm tabular-nums text-hero-ink">{index + 1} / {tickets.length}</span>
          <button type="button" onClick={() => step(1)} aria-label="Volgende ticket" className={CONTROL}>
            <ChevronRight size={20} />
          </button>
        </div>
      )}
      <p className="text-center text-[12px] text-hero-ink/75">Het scherm blijft aan. Zet voor de scanner je helderheid omhoog.</p>
    </div>,
    document.body,
  );
}
