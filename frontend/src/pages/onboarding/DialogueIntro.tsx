import { useState, useEffect, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import type { User } from "../../types";
import type { DialoguePhase } from "./types";

export function DialogueIntro({ me, onDone }: { me: User | undefined; onDone: () => void }) {
  const [mascotIn, setMascotIn]       = useState(false);
  const [phase, setPhase]             = useState<DialoguePhase>("talking");
  const [lineIndex, setLineIndex]     = useState(0);
  const [displayText, setDisplayText] = useState("");
  const [typing, setTyping]           = useState(false);
  const [showCaret, setShowCaret]     = useState(false);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startRef    = useRef<ReturnType<typeof setTimeout> | null>(null);
  // What's being typed, and what to do once it's fully shown — so a tap can
  // jump straight to the end of either.
  const fullTextRef = useRef("");
  const finishRef   = useRef<(() => void) | null>(null);

  const introLines = useMemo(() => [
    `Hé${me?.name ? `, ${me.name}` : ""}! Welkom bij Ankerd Con! 👋`,
    "Hier vind je alles rondom evenementen, transport, eten en meer.",
    "In vier korte stappen laat ik zien hoe het werkt, en dan kun je kiezen waar je heen gaat.",
  ], [me?.name]);

  function typeText(text: string, onFinish?: () => void) {
    if (intervalRef.current) clearInterval(intervalRef.current);
    fullTextRef.current = text;
    finishRef.current = onFinish ?? null;
    setDisplayText("");
    setTyping(true);
    setShowCaret(false);
    let i = 0;
    intervalRef.current = setInterval(() => {
      i++;
      setDisplayText(text.slice(0, i));
      if (i >= text.length) {
        clearInterval(intervalRef.current!);
        intervalRef.current = null;
        setTyping(false);
        setShowCaret(true);
        const finish = finishRef.current;
        finishRef.current = null;
        finish?.();
      }
    }, 28);
  }

  /** Show the whole line at once and carry on as if it had finished typing. */
  function skipTyping() {
    if (intervalRef.current) clearInterval(intervalRef.current);
    intervalRef.current = null;
    setDisplayText(fullTextRef.current);
    setTyping(false);
    setShowCaret(true);
    const finish = finishRef.current;
    finishRef.current = null;
    finish?.();
  }

  useEffect(() => {
    const t1 = setTimeout(() => setMascotIn(true), 300);
    startRef.current = setTimeout(() => { startRef.current = null; typeText(introLines[0]); }, 1000);
    return () => { clearTimeout(t1); if (startRef.current) clearTimeout(startRef.current); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    if (intervalRef.current) clearInterval(intervalRef.current);
  }, []);

  // Every tap moves things along, so clicking through without reading works
  // at any moment: before the first line has started, mid-line, and on the
  // closing reaction.
  function handleBoxTap() {
    if (phase !== "talking") return;
    if (typing) { skipTyping(); return; }
    if (displayText === "") {
      if (startRef.current) { clearTimeout(startRef.current); startRef.current = null; }
      setMascotIn(true);
      fullTextRef.current = introLines[0];
      setDisplayText(introLines[0]);
      setShowCaret(true);
      return;
    }
    const next = lineIndex + 1;
    if (next < introLines.length) {
      setLineIndex(next);
      typeText(introLines[next]);
    } else {
      setPhase("ready");
    }
  }

  return (
    <div
      className="fixed inset-0 flex select-none flex-col bg-paper"
      style={{ paddingTop: "env(safe-area-inset-top,0px)" }}
    >
      {/* Upper area — mascot */}
      <div className="relative mx-auto flex w-full max-w-xl flex-1 items-end overflow-hidden pl-5 pb-0 sm:pl-8">
        <motion.img
          src="/assets/images/ankerd-logo.webp"
          alt=""
          draggable={false}
          className="select-none pointer-events-none w-auto"
          style={{ height: "clamp(140px, 28vh, 240px)" }}
          initial={{ x: -40, opacity: 0 }}
          animate={mascotIn ? { x: 0, opacity: 1 } : {}}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>

      {/* Dialogue box */}
      <div
        className="relative z-10 mx-auto w-full max-w-xl shrink-0 px-3"
        style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom,0px))" }}
      >
        <div
          className="overflow-hidden rounded-hero border-2 border-outline bg-surface"
          onClick={handleBoxTap}
        >
          {/* Name bar */}
          <div className="flex items-center justify-between border-b-1.5 border-line px-5 pt-3.5 pb-3">
            <div className="flex items-center gap-2.5">
              <motion.div
                className="h-1.5 w-1.5 rounded-full bg-brand"
                animate={{ opacity: [1, 0.3, 1] }}
                transition={{ repeat: Infinity, duration: 1.8 }}
              />
              <span className="section-label">Mascotte</span>
            </div>
            {phase === "talking" && (
              <span className="font-mono text-[12px] tabular-nums text-ink-3">{lineIndex + 1} / {introLines.length}</span>
            )}
          </div>

          {/* Content */}
          <div className="px-5 pt-4 pb-5">

            {/* ── Phase: typewriter or reaction ── */}
            {(phase === "talking" || phase === "ready") && (
              <div className="relative">
                <p className="text-[16px] font-medium leading-relaxed text-ink sm:text-[17px]" style={{ minHeight: "3.6em" }}>
                  {displayText}
                  {typing && (
                    <motion.span
                      className="ml-0.5 inline-block h-[15px] w-[2px] rounded-full bg-ink align-middle"
                      animate={{ opacity: [1, 1, 0, 0] }}
                      transition={{ repeat: Infinity, duration: 0.5, ease: "linear", times: [0, 0.5, 0.5, 1] }}
                    />
                  )}
                </p>

                {showCaret && phase === "talking" && (
                  <div className="mt-3 flex items-center gap-1.5">
                    <span className="text-[12px] text-ink-3">Tik om verder te gaan</span>
                    <motion.span
                      className="text-[12px] text-ink-3"
                      animate={{ opacity: [0.3, 0.9, 0.3] }}
                      transition={{ repeat: Infinity, duration: 1.2 }}
                    >▼</motion.span>
                  </div>
                )}

                {phase === "ready" && showCaret && (
                  <motion.button
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: 0.4, duration: 0.25 }}
                    onClick={e => { e.stopPropagation(); onDone(); }}
                    className="btn-primary mt-4 px-5"
                  >
                    Aan de slag! <ArrowRight size={14} />
                  </motion.button>
                )}
              </div>
            )}

          </div>
        </div>
      </div>
    </div>
  );
}
