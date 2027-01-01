import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ImageOff, ExternalLink, X } from "lucide-react";
import { Link } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "../common/Button";
import { UserAvatar } from "../common/UserAvatar";
import { useActingPermissions } from "../../hooks/useUsers";
import { formatDate } from "../../utils/format";
import { safeHref } from "../../utils/validation";
import { routes } from "../../config/routes";
import type { Cosplay, CalendarEvent, User } from "../../types";
import { useBackClose } from "../../hooks/useBackClose";

/**
 * One cosplay in full. Like the filter, this is a *view of the cosplay sheet*
 * (with a back arrow to the list) rather than an overlay of its own: the sheet
 * supplies the header, so this is only the body and the delete footer.
 */
interface CosplayDetailBodyProps {
  cosplay: Cosplay;
  events: CalendarEvent[];
  users: User[];
  /** Leaves the sheet, e.g. when following a link to a day's page. */
  onLeave: () => void;
}

export function CosplayDetailBody({ cosplay, events, users, onLeave: onClose }: CosplayDetailBodyProps) {
  const [lightbox, setLightbox] = useState<string | null>(null);
  useBackClose(!!lightbox, () => setLightbox(null));
  useEffect(() => {
    if (!lightbox) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // the sheet underneath stays open
      setLightbox(null);
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightbox]);

  const user = users.find(
    (u) => u.name === cosplay.user_name || u.discord_username === cosplay.user_name,
  );

  const linkedEvents = cosplay.linked_event_ids
    .map((eid) => events.find((e) => e.id === eid))
    .filter((e): e is CalendarEvent => e !== undefined)
    .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <>
    <div className="space-y-8">

      <div className="flex items-center gap-3">
        <UserAvatar name={user?.name ?? cosplay.user_name} user={user} className="h-10 w-10 shrink-0 text-sm" />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-ink">{user?.name ?? cosplay.user_name}</p>
          <p className="flex flex-wrap gap-x-3 text-[13px]">
            {linkedEvents.map((e) => (
              <Link key={e.id} to={routes.event.view(e.id)} onClick={onClose} className="hit-area font-semibold text-brand-text hover:underline">
                {formatDate(e.date)}
              </Link>
            ))}
          </p>
        </div>
      </div>

      {/* ── Voorbeeldfoto's ── */}
      {cosplay.inspo_images.length > 0 && (
        <div>
          <p className="section-label mb-2">
            Voorbeeldfoto's
          </p>
          <div className={`grid gap-2 ${
            cosplay.inspo_images.length === 1
              ? "grid-cols-1"
              : cosplay.inspo_images.length === 2
              ? "grid-cols-2"
              : "grid-cols-2 sm:grid-cols-3"
          }`}>
            {cosplay.inspo_images.map((url, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setLightbox(url)}
                className="group relative aspect-square overflow-hidden rounded-xl border-1.5 border-line bg-sunken transition-colors hover:border-ink-3"
              >
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-ink-3">
                  <ImageOff size={16} />
                  <span className="text-[12px]">Niet beschikbaar</span>
                </div>
                <img loading="lazy" decoding="async"
                  src={url}
                  alt={`Inspiratie ${i + 1}`}
                  className="relative h-full w-full object-cover"
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {cosplay.notes && (
        <div>
          <p className="section-label">Notities</p>
          <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed text-ink-2">{cosplay.notes}</p>
        </div>
      )}
    </div>

    {/* Lightbox — rendered above the drawer (z-[500]) */}
    {lightbox && createPortal(
      <AnimatePresence>
        <motion.div
          key="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Inspiratie"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[500] flex items-center justify-center bg-scrim/90 p-4"
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            aria-label="Sluiten"
            className="hit-area absolute top-4 right-4 flex h-9 w-9 items-center justify-center rounded-xl bg-hero-ink/10 text-hero-ink hover:bg-hero-ink/20 transition-colors"
            onClick={() => setLightbox(null)}
          >
            <X size={16} />
          </button>
          <div className="flex max-h-full max-w-full flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
            <img loading="lazy" decoding="async"
              src={lightbox}
              alt="Inspiratie"
              className="min-h-0 max-w-full flex-1 rounded-xl object-contain"
            />
            {safeHref(lightbox) && (
              <a
                href={safeHref(lightbox)}
                target="_blank"
                rel="noopener noreferrer"
                className="hit-area inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-hero-ink/85 hover:text-hero-ink"
              >
                <ExternalLink size={14} /> Bekijk origineel
              </a>
            )}
          </div>
        </motion.div>
      </AnimatePresence>,
      document.body,
    )}
    </>
  );
}

/** "Wijzigen", shown only to the cosplayer themselves (or an admin); deleting is the last row of that form. */
export function CosplayDetailFooter({ cosplay, onEdit }: { cosplay: Cosplay; onEdit: () => void }) {
  const { canActFor } = useActingPermissions();
  if (!canActFor(cosplay.user_name)) return null;
  return <Button variant="soft" className="w-full" onClick={onEdit}>Wijzigen</Button>;
}
