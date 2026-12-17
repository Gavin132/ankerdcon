import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Play, X, Image } from "lucide-react";
import { useUserPhotos } from "../../hooks/useStories";
import { formatDate } from "../../utils/format";
import { useBackClose } from "../../hooks/useBackClose";
import { fullImage, gridImage } from "../../utils/storyMedia";
import type { UserStoryPhoto } from "../../types";
import { EmptyState } from "../common/EmptyState";

const ALL = "all";

/**
 * Every photo someone has put in an event story, newest first, with a chip per
 * event to narrow it down. Tap a photo to see it big and flip through.
 */
export function UserPhotos({ identifier, whose }: { identifier: string; whose?: string }) {
  const { data: photos = [], isLoading } = useUserPhotos(identifier);
  const [eventId, setEventId] = useState<string>(ALL);
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  const events = useMemo(() => {
    const seen = new Map<string, { id: string; name: string; count: number }>();
    for (const p of photos) {
      const id = p.event_id ?? "unknown";
      const entry = seen.get(id) ?? { id, name: p.event_name ?? "Onbekend evenement", count: 0 };
      entry.count += 1;
      seen.set(id, entry);
    }
    return [...seen.values()];
  }, [photos]);

  const shown = eventId === ALL ? photos : photos.filter((p) => (p.event_id ?? "unknown") === eventId);
  const active = openIndex !== null ? shown[openIndex] : undefined;

  return (
    <section className="card-surface overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-5 pb-3 pt-4 sm:px-6">
        <p className="section-label">Foto's</p>
        {photos.length > 0 && <span className="font-mono text-[12px] tabular-nums text-ink-3">{photos.length}</span>}
      </div>

      <div className="space-y-4 p-5 sm:p-6">
        {isLoading ? (
          <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="aspect-square animate-pulse rounded-lg bg-sunken" />
            ))}
          </div>
        ) : photos.length === 0 ? (
          <EmptyState compact icon={<Image size={22} />} title={whose ? `${whose} heeft nog geen foto's toegevoegd` : "Nog geen foto's toegevoegd"} />
        ) : (
          <>
            {events.length > 1 && (
              <div
                role="group"
                aria-label="Filter op evenement"
                className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {[{ id: ALL, name: "Alles", count: photos.length }, ...events].map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => setEventId(e.id)}
                    aria-pressed={eventId === e.id}
                    className={`chip shrink-0 ${eventId === e.id ? "chip-on" : "chip-off"}`}
                  >
                    {e.name} <span className="font-mono text-[12px] opacity-70">{e.count}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
              {shown.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setOpenIndex(i)}
                  className="group relative aspect-square overflow-hidden rounded-lg bg-sunken"
                >
                  <img
                    src={gridImage(p)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className="h-full w-full object-cover transition-opacity duration-200 group-hover:opacity-90"
                  />
                  {p.media_type === "video" && (
                    <span className="pointer-events-none absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-hero/65 text-hero-ink">
                      <Play size={12} fill="currentColor" />
                    </span>
                  )}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {active && openIndex !== null && (
        <Lightbox
          photo={active}
          position={`${openIndex + 1} / ${shown.length}`}
          onClose={() => setOpenIndex(null)}
          onPrev={openIndex > 0 ? () => setOpenIndex(openIndex - 1) : undefined}
          onNext={openIndex < shown.length - 1 ? () => setOpenIndex(openIndex + 1) : undefined}
        />
      )}
    </section>
  );
}

function Lightbox({
  photo,
  position,
  onClose,
  onPrev,
  onNext,
}: {
  photo: UserStoryPhoto;
  position: string;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}) {
  useBackClose(true, onClose);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowLeft") onPrev?.();
      if (e.key === "ArrowRight") onNext?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, onPrev, onNext]);

  const arrow =
    "absolute top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-hero-ink/10 text-hero-ink transition-colors hover:bg-hero-ink/20";

  return createPortal(
    <div className="fixed inset-0 z-[500] flex flex-col bg-scrim/95" onClick={onClose} role="dialog" aria-modal="true" aria-label="Foto">
      <div
        className="flex shrink-0 items-center justify-between gap-3 px-4 py-3 text-hero-ink"
        style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top, 0px))" }}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{photo.event_name ?? "Onbekend evenement"}</p>
          <p className="truncate text-xs text-hero-ink/60">
            {[photo.date ? formatDate(photo.date) : null, position].filter(Boolean).join(" · ")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Sluiten"
          className="hit-area flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-hero-ink/10 hover:bg-hero-ink/20"
        >
          <X size={16} />
        </button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4">
        {photo.media_type === "video" ? (
          <video
            key={photo.id}
            src={photo.image_url}
            poster={photo.poster_url ?? undefined}
            controls
            autoPlay
            playsInline
            className="max-h-full max-w-full object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <img loading="lazy" decoding="async" src={fullImage(photo)} alt="" className="max-h-full max-w-full object-contain" onClick={(e) => e.stopPropagation()} />
        )}
        {onPrev && (
          <button type="button" aria-label="Vorige" className={`${arrow} left-3`} onClick={(e) => { e.stopPropagation(); onPrev(); }}>
            <ChevronLeft size={22} />
          </button>
        )}
        {onNext && (
          <button type="button" aria-label="Volgende" className={`${arrow} right-3`} onClick={(e) => { e.stopPropagation(); onNext(); }}>
            <ChevronRight size={22} />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}
