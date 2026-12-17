import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useToastStore } from "../../store/toast.store";
import { useSheetStack } from "../trip/sheetStack";

export function ToastContainer() {
  const { toasts, removeToast, holdToast, releaseToast } = useToastStore();
  // Over a sheet the bottom edge is its Save button: the message goes to the top instead of covering it.
  const overSheet = useSheetStack().length > 0;

  return createPortal(
    // A live region: a screen reader reads out a message as it appears.
    <div role="status" aria-live="polite" className={`fixed left-1/2 z-[800] flex -translate-x-1/2 flex-col items-center gap-2 pointer-events-none w-full max-w-sm px-4 ${overSheet ? "top-[calc(1rem+env(safe-area-inset-top,0px))]" : "bottom-[calc(6rem+env(safe-area-inset-bottom,0px))] md:bottom-6"}`}>
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.18 }}
            // An error is spoken at once; the rest waits for a pause. While a pointer or the keyboard is on it the
            // toast stays, so "Ongedaan maken" can be reached.
            role={t.type === "error" ? "alert" : "status"}
            onPointerEnter={() => holdToast(t.id)}
            onPointerLeave={() => releaseToast(t.id)}
            onFocus={() => holdToast(t.id)}
            onBlur={() => releaseToast(t.id)}
            // Swipe it sideways to send it away, instead of waiting for it to go.
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.7}
            onDragEnd={(_, info) => {
              if (Math.abs(info.offset.x) > 80 || Math.abs(info.velocity.x) > 500) removeToast(t.id);
            }}
            className={`pointer-events-auto flex w-full items-center gap-3 rounded-xl border-1.5 bg-surface px-3 py-2.5 ${
              t.type === "error" ? "border-bad-fill" : "border-outline"
            }`}
          >
            <div
              /* The logo makes way on the narrowest phones, so "Ongedaan maken" and the close button stay on screen. */
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg overflow-hidden ${t.action ? "max-[359px]:hidden" : ""} ${
                t.type === "success"
                  ? "bg-brand"
                  : t.type === "error"
                  ? "bg-bad-fill"
                  : "bg-hero"
              }`}
            >
              <img
                src="/assets/images/ankerd-logo.webp"
                alt=""
                className="h-5 w-5 object-contain"
                style={{ filter: "brightness(0) invert(1)" }}
              />
            </div>
            <p className="min-w-0 flex-1 text-sm font-medium text-ink leading-tight">
              {t.message}
            </p>
            {t.action && (
              <button
                type="button"
                onClick={() => { removeToast(t.id); t.action?.run(); }}
                className="hit-area shrink-0 rounded-md px-2 py-1 text-[13px] font-bold text-brand-text hover:bg-sunken"
              >
                {t.action.label}
              </button>
            )}
            <button
              aria-label="Sluiten"
              onClick={() => removeToast(t.id)}
              className="hit-area shrink-0 flex h-6 w-6 items-center justify-center rounded-md text-ink-3 hover:text-ink hover:bg-sunken transition-colors"
            >
              <X size={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
