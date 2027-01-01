import { useRef, type ChangeEvent } from "react";
import { SheetRow, SheetRows } from "../trip/SheetRow";
import { TripSheet } from "../trip/TripSheet";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Opens the phone's gallery. */
  onGallery: () => void;
  onFiles: (files: File[]) => void;
}

/** Only a device you hold has a camera to point: on a computer the "add" button goes straight to the files. */
export const hasTouchCamera = () => window.matchMedia("(pointer: coarse)").matches;

/**
 * Where a story photo comes from. The camera is the phone's own (`capture`), so it has its flash, zoom and lenses, and what it
 * makes goes the same way as a photo from the gallery. The inputs stay outside the sheet: it is gone before the photo is there.
 */
export function StorySource({ open, onClose, onGallery, onFiles }: Props) {
  const photo = useRef<HTMLInputElement>(null);
  const video = useRef<HTMLInputElement>(null);
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    onFiles(files);
  };
  // The input is clicked inside the tap itself; a browser refuses it any later.
  const pick = (start: () => void) => () => { start(); onClose(); };
  return (
    <>
      <input ref={photo} type="file" accept="image/*" capture="environment" className="hidden" aria-label="Foto maken" onChange={onChange} />
      <input ref={video} type="file" accept="video/*" capture="environment" className="hidden" aria-label="Video opnemen" onChange={onChange} />
      <TripSheet open={open} onClose={onClose} title="Aan de story toevoegen">
        <SheetRows label="Waarvandaan">
          <SheetRow title="Foto maken" sub="Komt meteen in de story" onClick={pick(() => photo.current?.click())} />
          <SheetRow title="Video opnemen" onClick={pick(() => video.current?.click())} />
          <SheetRow title="Kies uit je galerij" sub="Ook meer tegelijk" onClick={pick(onGallery)} />
        </SheetRows>
        <p className="mt-4 text-[13px] text-ink-2">Wat je hier maakt, komt meestal niet in je eigen galerij.</p>
      </TripSheet>
    </>
  );
}
