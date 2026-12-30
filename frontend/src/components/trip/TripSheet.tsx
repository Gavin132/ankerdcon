import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { X, ChevronLeft } from "lucide-react";
import { motion, AnimatePresence, useDragControls } from "framer-motion";
import { AnimatedHeight } from "../common/AnimatedHeight";
import { peekOffset, PEEK_PX, registerSheet, setSheetHeight, unregisterSheet, useSheetStack } from "./sheetStack";
import { openBackEntry } from "../../utils/backStack";
import { trapTab } from "../../utils/focusTrap";
import { Button } from "../common/Button";

interface TripSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Shown as a back-chevron in place of the close-adjacent gap; goes to a previous view within the same sheet instead of closing it. */
  onBack?: () => void;
  footer?: React.ReactNode;
  /** One control under the title that rules the whole sheet (Heen/Terug, the day): stays in view while the rest scrolls. */
  headerExtra?: React.ReactNode;
  /** For a sheet opened over something that is not itself a TripSheet (an admin drawer): sits above it. A sheet over another TripSheet needs nothing; it is stacked by itself. */
  stacked?: boolean;
  /** Change this when the sheet swaps to another internal view (list ↔ form): the old view fades out, the new one slides in and the sheet eases to its new height. */
  viewKey?: string;
  /** A form: once something is typed, closing or going back by hand asks first ("Weggooien?") instead of losing it. */
  guard?: boolean;
  /** The same question for a form that knows itself that something changed (a switch, a chosen day), typed or not. */
  dirty?: boolean;
  /** A list to pick from: on a wide screen it stays a small drawer and scrolls inside. */
  short?: boolean;
  children: React.ReactNode;
}

/** How many sheets are open; the page behind stays locked until the last one closes. */
let scrollLocks = 0;

// The back gesture / Android back button closes the sheet on top, not the page underneath: each open
// sheet takes a history entry of its own (utils/backStack.ts, shared with every other overlay).

/**
 * A part of a trip (Vervoer, Cosplay, Kamers…), opened as a sheet from the
 * bottom over Event › Overzicht instead of navigating to its own page. Grows
 * with its content up to ~85% of the screen. `onBack` lets a sheet hold more
 * than one internal view (e.g. a list and an add-form) without stacking a
 * second overlay on top — only the header's X fully closes it.
 */
export function TripSheet({ open, onClose, title, subtitle, onBack, footer, headerExtra, viewKey, stacked, guard = false, dirty = false, short = false, children }: TripSheetProps) {
  // What was asked for while there was something typed: it waits for a yes in the footer.
  const [asking, setAsking] = useState<"close" | "back" | null>(null);
  const typed = useRef(false);
  const guardRef = useRef(guard);
  guardRef.current = guard;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  // "Weggooien" was the answer: the form still says it changed, but there is nothing left to ask.
  const discarded = useRef(false);
  // Read when a tap arrives: a sheet sliding out keeps its last buttons, and a second tap on "Opslaan" would save twice.
  const openRef = useRef(open);
  openRef.current = open;
  // The back gesture has used up the history entry when the sheet stays open after all: a new one is taken.
  const [entry, setEntry] = useState(0);
  const askOnceOwned = useRef<"close" | "back" | null>(null);

  useEffect(() => {
    typed.current = false;
    discarded.current = false;
    setAsking(null);
  }, [open, viewKey]);
  // True while this sheet owns a history entry of its own (see below).
  const ownsEntry = useRef(false);
  const dragControls = useDragControls();

  // A sheet opened while another is open lies on top of it. The one underneath stays in view as a
  // dimmed strip just above, like a page under a page (see sheetStack.ts), so it is clear where
  // "back" goes.
  const sheetId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);
  // The header and the footer only get a line while something is scrolled away under them.
  const bodyRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState({ above: false, below: false });
  const measure = () => {
    const el = bodyRef.current;
    if (!el) return;
    const above = el.scrollTop > 2;
    const below = el.scrollHeight - el.clientHeight - el.scrollTop > 2;
    setHidden((h) => (h.above === above && h.below === below ? h : { above, below }));
  };
  const stack = useSheetStack();
  const index = stack.findIndex((s) => s.id === sheetId);
  const covered = index !== -1 && index < stack.length - 1;
  const shift = covered ? peekOffset(stack, index) : 0;

  useEffect(() => {
    if (!open) return;
    registerSheet(sheetId);
    return () => unregisterSheet(sheetId);
  }, [open, sheetId]);

  // The offsets of the sheets underneath follow this sheet's height, which changes with its content.
  useEffect(() => {
    const el = sheetRef.current;
    if (!open || !el) return;
    const report = () => {
      setSheetHeight(sheetId, el.offsetHeight);
      measure();
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(el);
    if (bodyRef.current?.firstElementChild) observer.observe(bodyRef.current.firstElementChild);
    return () => observer.disconnect();
  }, [open, sheetId]);

  // Every way of closing by hand (X, backdrop, Escape, a downward drag) goes
  // through the history entry when there is one: going back pops it and the
  // popstate handler then calls onClose, exactly like the back gesture. Calling
  // onClose and undoing the entry afterwards is what used to reopen sheets that
  // the URL holds open (Vervoer, Kamers, a payment linked from a DM): onClose
  // rewrote the URL, and stepping back then landed on the older entry that
  // still had the sheet in it.
  const mustAsk = () => !discarded.current && (dirtyRef.current || (guardRef.current && typed.current));
  const mustAskRef = useRef(mustAsk);
  mustAskRef.current = mustAsk;
  const requestClose = () => {
    if (mustAsk()) {
      setAsking("close");
      return;
    }
    if (ownsEntry.current) {
      closing.current = true;
      window.history.back();
    } else onClose();
  };
  // Closing by the X also goes through the history: that step back must close, where the phone's own goes to the previous view.
  const closing = useRef(false);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  const requestCloseRef = useRef(requestClose);
  requestCloseRef.current = requestClose;
  // The latest onClose, for the history entry taken when the sheet opened (its own copy would be stale).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  // Only the sheet on top answers Escape, so one press never closes the whole stack.
  const onTopRef = useRef(true);
  onTopRef.current = !covered;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (!onTopRef.current) return;
      if (e.key === "Escape") requestCloseRef.current();
      if (e.key === "Tab") trapTab(e, sheetRef.current);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Focus moves into the sheet when it opens and back to what opened it when it closes.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => {
      const el = sheetRef.current;
      if (el && !el.contains(document.activeElement)) el.focus({ preventScroll: true });
    });
    return () => {
      cancelAnimationFrame(frame);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    scrollLocks++;
    document.body.style.overflow = "hidden";
    return () => {
      scrollLocks--;
      if (scrollLocks === 0) document.body.style.overflow = "";
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return openBackEntry(
      () => {
        const back = !closing.current && !!onBackRef.current;
        closing.current = false;
        if (mustAskRef.current()) askOnceOwned.current = back ? "back" : "close";
        else if (back) onBackRef.current!();
        else {
          onCloseRef.current();
          return;
        }
        setEntry((n) => n + 1);
      },
      (owns) => {
        ownsEntry.current = owns;
        if (!owns || !askOnceOwned.current) return;
        const wanted = askOnceOwned.current;
        askOnceOwned.current = null;
        // A second back press while the question is up means "never mind".
        setAsking((now) => (now ? null : wanted));
      },
    );
    // One history entry for the sheet's whole open lifetime, unless going back was turned into a question.
  }, [open, entry]);

  function discard() {
    const wanted = asking;
    typed.current = false;
    setAsking(null);
    if (wanted === "back") {
      onBack?.();
      return;
    }
    discarded.current = true;
    requestClose();
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0"
          onClickCapture={(e) => {
            if (openRef.current) return;
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{ zIndex: index > 0 ? 200 + index * 10 : stacked ? 210 : 150 }}
        >
          {/* Backdrop */}
          {/* cursor-pointer: iOS Safari does not deliver a tap to a plain div
              unless it looks clickable. */}
          <motion.div
            className={`absolute inset-0 cursor-pointer ${index > 0 ? "bg-scrim/30" : "bg-scrim/50"}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={requestClose}
          />

          {/* Slides up or down to leave the strip of the sheet above it showing, when there is one. */}
          <motion.div
            className="absolute inset-x-0 bottom-0 mx-auto w-full sm:max-w-xl"
            animate={{ y: shift }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
            style={{ pointerEvents: covered ? "none" : undefined }}
          >
          {/* Sheet. Dragged down by its handle (the pill and the header); a
              long or quick pull closes it, a short one springs back. A sheet on top of
              others is shorter by one strip each, so theirs stay in view. */}
          <motion.div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            tabIndex={-1}
            className={`flex w-full flex-col overflow-hidden outline-none rounded-t-sheet border-t-1.5 border-x-1.5 border-line bg-surface sm:border-x-1.5 ${short ? "lg:!max-h-[min(70dvh,560px)]" : ""}`}
            style={{ maxHeight: `calc(85dvh - ${Math.max(index, 0) * PEEK_PX}px)` }}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
            drag="y"
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.7 }}
            dragSnapToOrigin
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) requestClose();
            }}
          >
            {/* Drag handle: touch-action none so the browser does not scroll instead. */}
            <div
              className="shrink-0 cursor-grab touch-none active:cursor-grabbing"
              onPointerDown={(e) => dragControls.start(e)}
            >
            <div className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-full bg-line" aria-hidden />

            {/* Header */}
            <div className={`flex shrink-0 items-start justify-between gap-3 border-b px-5 pb-3 pt-2 ${hidden.above && !headerExtra ? "border-line" : "border-transparent"}`}>
              <div className="flex min-h-11 min-w-0 items-center gap-1.5">
                {onBack && (
                  <button
                    type="button"
                    onClick={() => (mustAsk() ? setAsking("back") : onBack())}
                    className="icon-btn -ml-1.5"
                    aria-label="Terug"
                  >
                    <ChevronLeft size={16} />
                  </button>
                )}
                <div className="min-w-0">
                  <h2 className="line-clamp-2 break-words font-display text-[28px] font-extrabold uppercase leading-none text-ink">
                    {title}
                  </h2>
                  {subtitle && <p className="mt-1 truncate text-[13px] text-ink-2">{subtitle}</p>}
                </div>
              </div>
              <button
                type="button"
                onClick={requestClose}
                className={`icon-btn ${covered ? "invisible" : ""}`}
                aria-label="Sluiten"
                tabIndex={covered ? -1 : undefined}
              >
                <X size={16} />
              </button>
            </div>
            </div>
            {headerExtra && <div className={`shrink-0 border-b px-5 pb-3 ${hidden.above ? "border-line" : "border-transparent"}`}>{headerExtra}</div>}

            {/* Scrollable body */}
            <div ref={bodyRef} onScroll={measure} className="sheet-body flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pb-6 pt-2" onInput={() => { typed.current = true; }}>
              <AnimatedHeight>
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={viewKey ?? "main"}
                    className="px-5"
                    initial={{ opacity: 0, x: viewKey ? 14 : 0 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: viewKey ? -14 : 0 }}
                    transition={{ duration: 0.16, ease: "easeOut" }}
                  >
                    {children}
                  </motion.div>
                </AnimatePresence>
              </AnimatedHeight>
            </div>

            {/* Sticky footer — padding-bottom set inline rather than via a
                `safe-bottom` utility class: that class also sets
                padding-bottom, and being defined later in the stylesheet it
                would win the cascade over this element's own `py-4`,
                silently zeroing it out on any device without a safe-area
                inset (i.e. most of them). `max()` keeps the base spacing on
                top of whatever inset there is instead of replacing it. */}
            {(footer || asking) && (
              <div
                className={`shrink-0 border-t bg-surface px-5 pt-3 ${hidden.below ? "border-line" : "border-transparent"}`}
                style={{ paddingBottom: "max(1rem, env(safe-area-inset-bottom, 0px))" }}
              >
                {asking && (
                  <div role="alertdialog" aria-label="Weggooien wat je hebt ingevuld?">
                    <p className="mb-3 text-center text-sm font-semibold text-ink">Weggooien wat je hebt ingevuld?</p>
                    <div className="grid grid-cols-2 gap-2">
                      <Button variant="danger" onClick={discard}>Weggooien</Button>
                      <Button autoFocus onClick={() => setAsking(null)}>Verder invullen</Button>
                    </div>
                  </div>
                )}
                {/* Kept in place while the question is up, so a save that is running keeps its button. */}
                <div className={asking ? "hidden" : undefined}>{footer}</div>
              </div>
            )}
          </motion.div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
