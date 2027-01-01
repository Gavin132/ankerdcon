import { useState } from "react";
import { Image, Play } from "lucide-react";
import { EmptyState } from "../common/EmptyState";
import { StoryUploadButton } from "../story/StoryUploadButton";
import { StoryViewer } from "../story/StoryViewer";
import { SheetSection } from "./SheetSection";
import { TripSheet } from "./TripSheet";
import { useIsViewer } from "../../hooks/useIsViewer";
import { useStoryPhotos, useStorySummary } from "../../hooks/useStories";
import { countOf } from "../../utils/format";
import { dayShort } from "../../utils/multiDay";
import { gridImage } from "../../utils/storyMedia";
import { photoDays, type PhotoDay } from "../../utils/tripPhotos";
import { tripUploadDay, type Trip } from "../../utils/trips";

/** Every photo of a trip, a grid per day (`?sheet=photos`). Tapping one opens that day's story on it. */
export function TripPhotosSheet({ trip, open, onClose }: { trip: Trip; open: boolean; onClose: () => void }) {
  const viewer = useIsViewer();
  const { data: summary } = useStorySummary(trip.eventIds);
  const days = photoDays(trip, summary);
  const total = days.reduce((sum, d) => sum + d.count, 0);
  const uploadDay = tripUploadDay(trip);
  const [viewing, setViewing] = useState<{ day: PhotoDay; index: number } | null>(null);

  return (
    <>
      <TripSheet open={open} onClose={onClose} title="Foto's" subtitle={total > 0 ? `${trip.title} · ${countOf(total, "foto", "foto's")}` : trip.title}>
        {uploadDay && !viewer && (
          <SheetSection>
            <div className="flex items-center justify-between gap-3">
              <p className="text-[13px] text-ink-2">Voeg toe wat jij hebt gemaakt.</p>
              <StoryUploadButton eventDayId={uploadDay.ev.id} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand text-brand-on" />
            </div>
          </SheetSection>
        )}
        {days.length === 0 ? (
          <SheetSection><EmptyState compact icon={<Image size={22} />} title="Nog geen foto's" /></SheetSection>
        ) : (
          days.map((day) => (
            <SheetSection key={day.key}>
              <DayGrid day={day} load={open} onOpen={(index) => setViewing({ day, index })} />
            </SheetSection>
          ))
        )}
      </TripSheet>
      <StoryViewer
        eventDayId={viewing?.day.dayId ?? ""}
        takenOn={viewing?.day.takenOn}
        initialIndex={viewing?.index}
        open={viewing !== null}
        onClose={() => setViewing(null)}
      />
    </>
  );
}

function DayGrid({ day, load, onOpen }: { day: PhotoDay; load: boolean; onOpen: (index: number) => void }) {
  const { data: photos = [], isLoading, isError, refetch } = useStoryPhotos(day.dayId, { enabled: load, takenOn: day.takenOn });
  const label = `${dayShort(day.date)} ${day.date.getDate()}`;
  return (
    <>
      <div className="mb-2 flex items-center justify-between gap-3">
        <h3 className="text-[14px] font-semibold text-ink">{label} <span className="font-normal text-ink-3">· {countOf(day.count, "foto", "foto's")}</span></h3>
        <button type="button" onClick={() => onOpen(0)} className="btn-ghost btn-compact -mr-2 px-2.5"><Play size={14} /> Afspelen</button>
      </div>
      {isError ? (
        <button type="button" onClick={() => void refetch()} className="btn-soft w-full px-4">Laden mislukt. Opnieuw proberen</button>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {isLoading
            ? Array.from({ length: Math.min(day.count, 6) }, (_, i) => <span key={i} className="aspect-square animate-pulse rounded-lg bg-sunken" />)
            : photos.map((p, i) => (
                <button key={p.id} type="button" onClick={() => onOpen(i)} aria-label={`Foto ${i + 1} van ${label}, van ${p.uploaded_by}`} className="relative aspect-square overflow-hidden rounded-lg bg-sunken">
                  {gridImage(p) && <img src={gridImage(p)} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />}
                  {p.media_type === "video" && (
                    <span className="pointer-events-none absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-hero/65 text-hero-ink"><Play size={12} fill="currentColor" /></span>
                  )}
                </button>
              ))}
        </div>
      )}
    </>
  );
}
