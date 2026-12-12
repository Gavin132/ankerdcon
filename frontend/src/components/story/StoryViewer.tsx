import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { animate, motion, AnimatePresence, useDragControls, useMotionValue, useTransform } from "framer-motion";
import { X, Trash2, Share2, Download, FolderDown, Loader2, Play, Volume2, VolumeX } from "lucide-react";
import { useStoryPhotos, useMarkStorySeen, useDeleteStoryPhoto } from "../../hooks/useStories";
import { useMyNames } from "../../hooks/useUsers";
import { useBackClose } from "../../hooks/useBackClose";
import { useDataSaverStore } from "../../store/dataSaver.store";
import { downloadAllStoryPhotos, downloadStoryPhoto } from "../../services/stories.service";
import { toast } from "../../store/toast.store";
import { ApiError } from "../../lib/api/client";
import { UserAvatar } from "../common/UserAvatar";
import { fullImage } from "../../utils/storyMedia";
import type { StoryPhoto } from "../../types";

const SLIDE_DURATION_MS = 5000;

interface StoryViewerProps {
  eventDayId: string;
  open: boolean;
  onClose: () => void;
  /** Photo to start on (position in the day's story). Defaults to the first. */
  initialIndex?: number;
  /** Shows the photos of a day just before or after the event instead of the event day itself. */
  takenOn?: string | null;
}

/** Full-screen Instagram-style tap-through photo story. */
export function StoryViewer({ eventDayId, open, onClose, initialIndex = 0, takenOn = null }: StoryViewerProps) {
  // Latched, not the raw prop — a caller that stores "which day is open" as
  // a single `string | null` (see HubPage.tsx) naturally passes an empty
  // string in the same render that flips `open` to false, while the exit
  // fade is still playing. Latching onto the last real id keeps every hook
  // below correctly scoped for the whole close animation instead of firing
  // requests against an empty id.
  const [activeEventDayId, setActiveEventDayId] = useState(eventDayId);
  const [activeTakenOn, setActiveTakenOn] = useState(takenOn);
  useEffect(() => {
    if (eventDayId) {
      setActiveEventDayId(eventDayId);
      setActiveTakenOn(takenOn);
    }
  }, [eventDayId, takenOn]);

  // `open` alone isn't enough to gate the fetch: on the render where a story
  // first opens, `open` flips true one render before the latching effect
  // above has a chance to run, so `activeEventDayId` can still be the
  // initial empty string for that one render — firing a request against
  // "" (a 404, since the backend route needs a real id segment). Requiring
  // a non-empty id too keeps the query disabled until the effect catches up.
  const { data: photos = [] } = useStoryPhotos(activeEventDayId, { enabled: open && !!activeEventDayId, alwaysFresh: true, takenOn: activeTakenOn });
  const { isMine } = useMyNames();
  const markSeen = useMarkStorySeen(activeEventDayId);
  const deletePhoto = useDeleteStoryPhoto(activeEventDayId);

  const [index, setIndex] = useState(0);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const dragY = useMotionValue(0);
  const dragControls = useDragControls();
  const dragBackground = useTransform(dragY, [0, 320], ["rgba(8,12,15,1)", "rgba(8,12,15,0.25)"]);
  const highestSeqRef = useRef(0);

  // Video: sound on if the browser lets it (opening the story was a tap, so it usually does),
  // otherwise muted with the speaker button to turn it on. One choice for the whole story.
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [failedVideoId, setFailedVideoId] = useState<string | null>(null);
  // Data saver (Instellingen): a video is only fetched once it has been tapped, and nothing is loaded ahead.
  const dataSaver = useDataSaverStore((s) => s.on);
  const [tappedVideos, setTappedVideos] = useState<Set<string>>(() => new Set());
  const videoProgress = useMotionValue(0);
  /** The motion photo whose clip is playing. */
  const [playingId, setPlayingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setIndex(initialIndex);
      highestSeqRef.current = 0;
    }
  // initialIndex only says where to start; a new one must not move an open viewer.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, eventDayId, takenOn]);

  // dragY lives on this component, not the sheet it drags — the sheet unmounts
  // on close but this doesn't, so a swipe-close leaves it sitting wherever the
  // exit animation left it (see the exit prop below) instead of back at 0.
  // Reset it before the sheet mounts again (useLayoutEffect: before paint, so
  // there's no one-frame flash of the last close's offset), every open.
  useLayoutEffect(() => {
    if (open) dragY.set(0);
  }, [open, dragY]);

  useEffect(() => {
    const photo = photos[index];
    if (photo) highestSeqRef.current = Math.max(highestSeqRef.current, photo.seq);
  }, [index, photos]);

  // Photos are big and the connection is often poor: start loading the next
  // two while this one is on screen, so tapping on doesn't leave the previous
  // photo sitting there (the <img> is keyed per photo, so a slow one shows
  // black rather than the old picture). A video only gets its still frame loaded
  // ahead: the video itself is far too big to fetch on a guess.
  useEffect(() => {
    if (!open || dataSaver) return;
    for (const p of [photos[index + 1], photos[index + 2]]) {
      if (p) new Image().src = p.media_type === "video" ? (p.poster_url ?? "") : fullImage(p);
    }
  }, [open, index, photos, dataSaver]);

  const currentId = photos[index]?.id;
  const currentIsVideo = photos[index]?.media_type === "video";
  const heldVideo = dataSaver && currentIsVideo && !!currentId && !tappedVideos.has(currentId);

  // The progress bar. A video's follows the video itself (the story moves on when it ends, see onEnded);
  // a photo's, and that of a video this device cannot play, fills over SLIDE_DURATION_MS and then moves on.
  // Driven by hand rather than by an animation: it is a timer the story depends on, which must not be
  // skipped when the person asked their device for reduced motion (see MotionConfig in App.tsx).
  const timed = !!currentId && (!currentIsVideo || failedVideoId === currentId);
  const playingMotion = !!currentId && playingId === currentId;
  // Going to another photo, or closing, stops it: it plays when asked for, once.
  useEffect(() => setPlayingId(null), [currentId, open]);
  useEffect(() => {
    videoProgress.set(0);
    setBuffering(false);
    // The photo's own time starts over after its clip.
    if (!open || !currentId || playingMotion) return;
    let frame = 0;
    if (timed) {
      let elapsed = 0;
      let last = performance.now();
      const tick = (now: number) => {
        // A hidden tab stops asking for frames; the gap after it must not count as time spent on the photo.
        elapsed += Math.min(now - last, 250);
        last = now;
        videoProgress.set(Math.min(1, elapsed / SLIDE_DURATION_MS));
        if (elapsed >= SLIDE_DURATION_MS) nextRef.current();
        else frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    } else {
      const tick = () => {
        const v = videoRef.current;
        if (v && v.duration) videoProgress.set(v.currentTime / v.duration);
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(frame);
  }, [open, currentId, timed, playingMotion, videoProgress]);

  /** The seek bar under a video. Its position follows the video without re-rendering, like the bar on top. */
  const seekRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => videoProgress.on("change", (p) => {
    if (seekRef.current) seekRef.current.value = String(p);
  }), [videoProgress]);
  const attachSeek = useCallback((el: HTMLInputElement | null) => {
    seekRef.current = el;
    // A native listener: the swipe-to-close listens on the dialog itself, and would otherwise take the drag.
    el?.addEventListener("pointerdown", (e) => e.stopPropagation());
  }, []);

  function seek(fraction: number) {
    const v = videoRef.current;
    if (v && v.duration) v.currentTime = fraction * v.duration;
  }

  function startVideo(v: HTMLVideoElement) {
    // A browser that cannot decode the picture (HEVC, from many phones, without hardware for it) still plays the
    // sound over a black screen and reports no error: no width is the only sign.
    if (!v.videoWidth) {
      if (currentId) setFailedVideoId(currentId);
      return;
    }
    v.muted = muted;
    v.play().catch(() => {
      // Sound is not allowed without a tap on this page: play on mute, the speaker button undoes it.
      v.muted = true;
      setMuted(true);
      v.play().catch(() => {});
    });
  }

  const flushSeen = useCallback(() => {
    // A day beside the event has no ring, so nothing to mark: its photos must not move the event day's marker.
    if (!activeTakenOn && highestSeqRef.current > 0) markSeen.mutate(highestSeqRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventDayId, activeTakenOn]);

  const handleClose = useCallback(() => {
    flushSeen();
    onClose();
  }, [flushSeen, onClose]);

  // The back gesture closes the story. Without an entry of its own it left the app when the story was the first
  // thing opened (a story is state, not a page, so there was nothing for the gesture to step back over).
  useBackClose(open, handleClose);

  // Escape closes it, as it does every other layer over a page.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // a sheet underneath should stay open
      handleClose();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, handleClose]);

  const next = useCallback(() => {
    // Side effects (flushSeen/onClose) belong here, in the event handler —
    // not inside the setIndex updater, which StrictMode double-invokes in
    // dev and would otherwise fire them twice.
    if (index + 1 >= photos.length) {
      flushSeen();
      onClose();
      return;
    }
    setIndex(index + 1);
  }, [index, photos.length, flushSeen, onClose]);

  const nextRef = useRef(next);
  nextRef.current = next;

  const prev = useCallback(() => {
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  async function handleShare(imageUrl: string) {
    if (navigator.share) {
      try {
        await navigator.share({ url: imageUrl });
        return;
      } catch (err) {
        // AbortError just means the user dismissed the native share sheet —
        // leave it at that instead of surprising them with a clipboard copy.
        if ((err as Error)?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(imageUrl);
      toast("success", "Link gekopieerd!");
    } catch {
      toast("error", "Kon niet delen.");
    }
  }

  async function handleDownload(photo: StoryPhoto) {
    setDownloadingId(photo.id);
    try {
      const blob = await downloadStoryPhoto(photo.id);
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = blobUrl;
      const ext = photo.image_url.split("?")[0].split(".").pop() || "jpg";
      a.download = `ankerd-story-${photo.created_at.slice(0, 10)}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
    } catch {
      toast("error", "Kon het bestand niet downloaden.");
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleDownloadAll() {
    setDownloadingAll(true);
    try {
      await downloadAllStoryPhotos(activeEventDayId, activeTakenOn);
    } catch {
      toast("error", "Kon de foto's niet downloaden.");
    } finally {
      setDownloadingAll(false);
    }
  }

  async function handleDelete(photoId: string) {
    // The photo leaves the list straight away (see useDeleteStoryPhoto), so move on now too.
    const deleting = deletePhoto.mutateAsync(photoId);
    if (photos.length <= 1) handleClose();
    else if (index >= photos.length - 1) setIndex(Math.max(0, index - 1));
    try {
      await deleting;
      toast("success", "Foto verwijderd.");
    } catch (err) {
      // With the reason: "try again" alone left nobody able to say why it keeps failing.
      const reason = err instanceof ApiError ? ` (${err.status || "geen antwoord"}: ${err.message})` : "";
      toast("error", `Kon de foto niet verwijderen. Hij staat er weer; probeer het opnieuw.${reason}`);
    }
  }

  if (typeof window === "undefined") return null;

  const current = photos[index];

  return createPortal(
    <AnimatePresence>
      {open && current && (
        // Swipe down to close, Instagram-style: the photo follows the finger
        // and the black fades out as it goes; a long or quick pull closes it,
        // a short one springs back. The tap zones and buttons still work for
        // plain taps (a drag past the threshold cancels the click itself).
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Story"
          className="fixed inset-0 z-[600] flex flex-col"
          style={{ y: dragY, backgroundColor: dragBackground }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: 120, transition: { duration: 0.18 } }}
          drag="y"
          // Swipe-to-close is a touch gesture. With a mouse it made no sense and
          // was how the viewer got stuck a few hundred pixels down: dragging the
          // photo starts the browser's own image drag, which cancels the pointer
          // without an end event, so the spring back never ran.
          dragListener={false}
          dragControls={dragControls}
          onPointerDown={(e) => {
            if (e.pointerType !== "mouse") dragControls.start(e);
          }}
          dragDirectionLock
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 1 }}
          onDragEnd={(_, info) => {
            if (info.offset.y > 120 || info.velocity.y > 600) handleClose();
            // Below the threshold: spring back by hand rather than
            // dragSnapToOrigin, which would race the exit animation above
            // for the same value on the close path.
            else animate(dragY, 0, { type: "spring", stiffness: 500, damping: 40 });
          }}
        >
          {/* Progress bars */}
          <div className="flex gap-1 px-3 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] shrink-0">
            {photos.map((p, i) => (
              <div key={p.id} className="h-[3px] flex-1 rounded-full bg-hero-ink/25 overflow-hidden">
                {i < index && <div className="h-full w-full bg-hero-ink" />}
                {i === index && <motion.div className="h-full w-full bg-hero-ink origin-left" style={{ scaleX: videoProgress }} />}
              </div>
            ))}
          </div>

          {/* Header */}
          <div className="flex items-center justify-between px-4 py-3 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <UserAvatar name={current.uploaded_by} className="h-6 w-6 text-[9px] !border-0" />
              <p className="truncate text-xs font-semibold text-hero-ink">{current.uploaded_by}</p>
            </div>
            <div className="flex items-center gap-2">
              {current.media_type === "video" && failedVideoId !== current.id && (
                <button
                  type="button"
                  onClick={() => {
                    const nowMuted = !muted;
                    setMuted(nowMuted);
                    if (videoRef.current) videoRef.current.muted = nowMuted;
                  }}
                  aria-label={muted ? "Geluid aan" : "Geluid uit"}
                  className="hit-area flex h-9 w-9 items-center justify-center rounded-full text-hero-ink/75 transition-colors hover:bg-hero-ink/10 hover:text-hero-ink"
                >
                  {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              )}
              <button
                type="button"
                onClick={() => handleShare(current.image_url)}
                aria-label="Delen"
                title="Delen"
                className="hit-area flex h-9 w-9 items-center justify-center rounded-full text-hero-ink/75 transition-colors hover:bg-hero-ink/10 hover:text-hero-ink"
              >
                <Share2 size={16} />
              </button>
              <button
                type="button"
                disabled={downloadingAll}
                onClick={handleDownloadAll}
                title="Alle foto's van deze dag downloaden als zip"
                aria-label="Alle foto's van deze dag downloaden"
                className="hit-area flex h-9 w-9 items-center justify-center rounded-full text-hero-ink/75 transition-colors hover:bg-hero-ink/10 hover:text-hero-ink disabled:opacity-50"
              >
                {downloadingAll ? <Loader2 size={16} className="animate-spin" /> : <FolderDown size={16} />}
              </button>
              <button
                type="button"
                disabled={downloadingId === current.id}
                onClick={() => handleDownload(current)}
                aria-label="Foto downloaden"
                title="Foto downloaden"
                className="hit-area flex h-9 w-9 items-center justify-center rounded-full text-hero-ink/75 transition-colors hover:bg-hero-ink/10 hover:text-hero-ink disabled:opacity-50"
              >
                {downloadingId === current.id ? (
                  <Loader2 size={16} className="animate-spin" />
                ) : (
                  <Download size={16} />
                )}
              </button>
              {isMine(current.uploaded_by) && (
                <button
                  type="button"
                  onClick={() => handleDelete(current.id)}
                  aria-label="Foto verwijderen"
                  title="Foto verwijderen"
                  className="hit-area flex h-9 w-9 items-center justify-center rounded-full text-hero-ink/75 transition-colors hover:bg-hero-ink/10 hover:text-hero-ink"
                >
                  <Trash2 size={16} />
                </button>
              )}
              <button
                type="button"
                onClick={handleClose}
                aria-label="Sluiten"
                title="Sluiten"
                className="hit-area flex h-9 w-9 items-center justify-center rounded-full text-hero-ink/75 transition-colors hover:bg-hero-ink/10 hover:text-hero-ink"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* Photo + tap zones */}
          <div className="relative flex-1 min-h-0">
            {heldVideo ? (
              <>
                {current.poster_url && (
                  <img src={current.poster_url} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-contain" />
                )}
                <button
                  type="button"
                  onClick={() => setTappedVideos((s) => new Set(s).add(current.id))}
                  className="btn-primary absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2 gap-2 px-4"
                >
                  <Play size={16} />
                  Video afspelen
                </button>
              </>
            ) : current.media_type === "video" && failedVideoId === current.id ? (
              <>
                {current.poster_url && (
                  <img src={current.poster_url} alt="" draggable={false} className="absolute inset-0 h-full w-full select-none object-contain" />
                )}
                <p className="pointer-events-none absolute inset-x-6 top-1/2 -translate-y-1/2 rounded-lg bg-scrim/70 p-3 text-center text-sm text-hero-ink">
                  Deze video kan op dit apparaat niet worden afgespeeld. Download hem, of bekijk hem op je telefoon.
                </p>
              </>
            ) : current.media_type === "video" ? (
              <>
                <video
                  key={current.id}
                  ref={videoRef}
                  src={current.image_url}
                  poster={current.poster_url ?? undefined}
                  playsInline
                  preload="auto"
                  disablePictureInPicture
                  draggable={false}
                  className="absolute inset-0 h-full w-full select-none object-contain"
                  onLoadedMetadata={(e) => startVideo(e.currentTarget)}
                  onWaiting={() => setBuffering(true)}
                  onPlaying={() => setBuffering(false)}
                  onEnded={next}
                  onError={() => setFailedVideoId(current.id)}
                />
                {buffering && (
                  <Loader2 size={28} className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-spin text-hero-ink/80" />
                )}
              </>
            ) : (
              <img
                key={current.id}
                src={fullImage(current)}
                alt=""
                draggable={false}
                className="absolute inset-0 h-full w-full select-none object-contain"
              />
            )}
            <button type="button" aria-label="Vorige" onClick={prev} className="absolute inset-y-0 left-0 w-1/3" />
            <button type="button" aria-label="Volgende" onClick={next} className="absolute inset-y-0 right-0 w-2/3" />
            {current.motion_url &&
              (playingMotion ? (
                <video
                  key={current.id}
                  src={current.motion_url}
                  autoPlay
                  playsInline
                  disablePictureInPicture
                  className="pointer-events-none absolute inset-0 h-full w-full select-none object-contain"
                  onEnded={() => setPlayingId(null)}
                  onError={() => {
                    setPlayingId(null);
                    toast("error", "Kon de beweging niet afspelen.");
                  }}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setPlayingId(current.id)}
                  className="btn-secondary absolute bottom-3 left-1/2 -translate-x-1/2 gap-2 px-4"
                >
                  <Play size={16} />
                  Afspelen
                </button>
              ))}
            {/* After the tap zones, so it lies on top of them. */}
            {current.media_type === "video" && !heldVideo && failedVideoId !== current.id && (
              <input
                key={current.id}
                ref={attachSeek}
                type="range"
                min={0}
                max={1}
                step={0.001}
                defaultValue={0}
                aria-label="Zoeken in de video"
                onChange={(e) => seek(Number(e.target.value))}
                className="absolute inset-x-4 bottom-[env(safe-area-inset-bottom,0px)] z-10 h-11 accent-hero-ink"
              />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
