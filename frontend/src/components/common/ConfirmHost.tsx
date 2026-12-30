import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useConfirmStore } from "../../store/confirm.store";
import { useBackClose } from "../../hooks/useBackClose";
import { Button } from "./Button";
import { trapTab } from "../../utils/focusTrap";

/** Shows the question `askConfirm()` was called with, as a sheet from the bottom like everything else that opens. Mounted once, in App. */
export function ConfirmHost() {
  const request = useConfirmStore((s) => s.request);
  const answer = useConfirmStore((s) => s.answer);
  // Going back answers "no".
  useBackClose(!!request, () => answer("no"));
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus lands on the safe answer ("Annuleren"), so Enter on the button that asked cannot confirm it again; Tab stays in
  // the dialog, Escape says no, and focus goes back to what asked.
  useEffect(() => {
    if (!request) return;
    const opener = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => dialogRef.current?.querySelector<HTMLElement>("[data-safe]")?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") answer("no");
      if (e.key === "Tab") trapTab(e, dialogRef.current);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [request, answer]);

  return createPortal(
    <AnimatePresence>
      {request && (
        <div className="fixed inset-0 z-[700] flex items-end justify-center">
          <motion.div
            className="absolute inset-0 bg-scrim/50"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => answer("no")}
          />
          <motion.div
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            tabIndex={-1}
            aria-label={request.title}
            className="relative w-full rounded-t-sheet border-x-1.5 border-t-1.5 border-line bg-surface px-5 pt-6 sm:max-w-xl"
            style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom, 0px))" }}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
          >
            <h2 className="font-display text-[28px] font-extrabold uppercase leading-none text-ink">{request.title}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{request.message}</p>
            {/* Three answers do not fit beside each other on a phone: then they are under each other, "no" last. */}
            <div className={`mt-6 grid gap-2 ${request.altLabel ? "grid-cols-1" : "grid-cols-2"}`}>
              {request.altLabel && <Button variant="soft" onClick={() => answer("alt")}>{request.altLabel}</Button>}
              <Button variant="soft" data-safe className={request.altLabel ? "order-last" : ""} onClick={() => answer("no")}>
                {request.cancelLabel}
              </Button>
              <Button className={request.altLabel ? "order-first" : ""} variant={request.destructive ? "danger" : "primary"} onClick={() => answer("yes")}>
                {request.confirmLabel}
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
