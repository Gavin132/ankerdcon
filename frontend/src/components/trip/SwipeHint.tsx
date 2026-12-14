import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, ChevronRight } from "lucide-react";

const SEEN_KEY = "ankerd-seen-swipe-hint";
const AUTO_DISMISS_MS = 6000;

function hasSeen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    // storage unavailable (private mode) — shows again next visit, harmless
  }
}

/**
 * A one-time nudge that swiping the event page moves between trips — shown
 * once ever (above the bottom bar, so it covers no title or button at the top), on the first trip page a device can actually swipe on (more
 * than one trip to go to), then never again. `dismissedBy` lets the page
 * cut it short the moment someone actually swipes for real: teaching a
 * gesture by getting in the way of using it would defeat the point.
 */
export function SwipeHint({ enabled, dismissedBy }: { enabled: boolean; dismissedBy: number }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    // Only where there is something to swipe with: a mouse has the switcher.
    if (!enabled || hasSeen() || !window.matchMedia("(pointer: coarse)").matches) return;
    setShow(true);
    markSeen();
    const t = window.setTimeout(() => setShow(false), AUTO_DISMISS_MS);
    return () => window.clearTimeout(t);
    // Only ever arms once, when a swipeable trip page is first reached.
  }, [enabled]);

  // A real swipe already taught the lesson — cut the hint short instead of
  // lingering over the page it just demonstrated.
  useEffect(() => {
    if (dismissedBy > 0) setShow(false);
  }, [dismissedBy]);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center px-4" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 84px)" }}>
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ y: 16, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 16, opacity: 0 }}
            transition={{ type: "spring", damping: 24, stiffness: 300 }}
            className="flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-paper"
          >
            <motion.span
              aria-hidden
              animate={{ x: [0, -3, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
              className="flex shrink-0 text-paper/60"
            >
              <ChevronLeft size={16} />
            </motion.span>
            <span className="text-[12.5px] font-semibold">Swipe voor andere evenementen</span>
            <motion.span
              aria-hidden
              animate={{ x: [0, 3, 0] }}
              transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
              className="flex shrink-0 text-paper/60"
            >
              <ChevronRight size={16} />
            </motion.span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
