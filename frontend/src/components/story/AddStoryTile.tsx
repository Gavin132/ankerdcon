import { ImagePlus, Plus, Loader2, UploadCloud } from "lucide-react";
import { useState } from "react";
import { StorySource, hasTouchCamera } from "./StorySource";
import { useStoryPhotoPicker } from "../../hooks/useStoryPhotoPicker";
import { usePendingStoryUploadsStore } from "../../store/pendingStoryUploads.store";
import { toast } from "../../store/toast.store";

interface AddStoryTileProps {
  /** The day a photo added here lands in, by upload time — never the day
   * the photo itself depicts. `null` when no trip day is open for upload
   * yet (see the 1-day-early buffer in HubPage), rendering a grayed-out,
   * non-interactive version so the feature is still discoverable. */
  eventDayId: string | null;
}

/** Instagram-style "add to your story" tile — a dashed camera circle with a
 * small plus badge overlapping its corner, always the first tile in the
 * Hub's story row. */
export function AddStoryTile({ eventDayId }: AddStoryTileProps) {
  const picker = useStoryPhotoPicker(eventDayId);
  const [choosing, setChoosing] = useState(false);
  const start = () => (hasTouchCamera() ? setChoosing(true) : picker.open());
  const pendingCount = usePendingStoryUploadsStore((s) =>
    eventDayId ? s.items.filter((i) => i.eventDayId === eventDayId).length : 0,
  );

  const busy = picker.busy;
  const disabled = eventDayId === null;

  function handleClick() {
    if (disabled) {
      toast("info", "Er is nog geen evenement om foto's aan toe te voegen.");
      return;
    }
    start();
  }

  return (
    <div className={`flex flex-col items-center gap-1.5 shrink-0 w-16 ${disabled ? "opacity-40" : ""}`}>
      <input ref={picker.inputRef} {...picker.inputProps} />
      <StorySource open={choosing} onClose={() => setChoosing(false)} onGallery={picker.open} onFiles={picker.addFiles} />
      <button
        type="button"
        disabled={busy}
        onClick={handleClick}
        aria-label="Foto's of video's toevoegen aan de story"
        className="relative flex h-16 w-16 items-center justify-center rounded-full border-1.5 border-dashed border-ink-3/60 transition-colors hover:border-ink-3 disabled:cursor-not-allowed"
      >
        {busy ? (
          <Loader2 size={16} className="animate-spin text-ink-3" />
        ) : pendingCount > 0 ? (
          <UploadCloud size={16} className="text-warn" />
        ) : (
          <ImagePlus size={16} className="text-ink-3" />
        )}
        <span
          className={`absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border-1.5 ${
            disabled ? "border-line bg-sunken text-ink-3" : "border-outline bg-brand text-brand-on"
          }`}
        >
          <Plus size={12} strokeWidth={3} />
        </span>
        {pendingCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warn-fill px-1 font-mono text-[12px] font-bold text-warn-on">
            {pendingCount}
          </span>
        )}
      </button>
      <span className="max-w-full truncate text-[12px] font-semibold text-ink-2">
        {picker.progress?.fraction !== undefined
          ? `${Math.round(picker.progress.fraction * 100)}%`
          : picker.progress && picker.progress.total > 1
            ? `${picker.progress.done}/${picker.progress.total}`
            : "Voeg toe"}
      </span>
    </div>
  );
}
