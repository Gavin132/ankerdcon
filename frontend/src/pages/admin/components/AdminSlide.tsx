import { useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { UNSAFE_LocationContext as LocationContext, useLocation, useNavigate, useNavigationType, useOutlet } from "react-router-dom";
import { AnimatePresence, animate, motion, useMotionValue, usePresence, useReducedMotion, useTransform, type MotionValue } from "framer-motion";
import { routes } from "../../../config/routes";
import { onOverlayEntry } from "../../../utils/backStack";
import { readSwipe, swipeLeaves, SYSTEM_EDGE } from "../../../utils/swipeBack";
import { AdminHomePage } from "../AdminHomePage";

/** How far the menu is pushed aside under an open page, in percent: it comes back a little as the page leaves. */
const MENU_SHIFT = 25;

/** Going to the menu: back in the history to where it was, so the page does not come up again on the next "back". */
function useToMenu() {
  const navigate = useNavigate();
  const location = useLocation();
  const type = useNavigationType();
  const trail = useRef<{ key: string; menu: boolean }[]>([]);

  useEffect(() => {
    const entry = { key: location.key, menu: location.pathname === routes.admin.base };
    const all = trail.current;
    if (all[all.length - 1]?.key === entry.key) return;
    const known = all.findIndex((e) => e.key === entry.key);
    if (type === "PUSH") trail.current = [...all, entry];
    else if (type === "REPLACE") trail.current = [...all.slice(0, -1), entry];
    else trail.current = known === -1 ? [entry] : all.slice(0, known + 1);
  }, [location, type]);

  return () => {
    const steps = [...trail.current].reverse().findIndex((e) => e.menu);
    if (steps < 1) {
      navigate(routes.admin.base, { replace: true });
      return;
    }
    navigate(-steps);
    // A sheet can leave an entry of its own behind, and then that many steps back is not the menu yet.
    window.setTimeout(() => {
      const { pathname } = window.location;
      if (pathname !== routes.admin.base && pathname.startsWith(`${routes.admin.base}/`)) navigate(routes.admin.base, { replace: true });
    }, 400);
  };
}

/** A map, a slider or a strip that scrolls sideways needs the sideways finger itself. */
function needsSideways(target: EventTarget | null, until: HTMLElement): boolean {
  for (let el = target as HTMLElement | null; el && el !== until; el = el.parentElement) {
    if (el.matches(".leaflet-container, input[type=range], [role=slider]") || el === document.activeElement) return true;
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/** The open page. `gone` is 0 while it covers the menu and 1 when it is off the screen to the right. */
function SlidingPage({ gone, onLeave, children }: { gone: MotionValue<number>; onLeave: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [present, remove] = usePresence();
  const still = useReducedMotion();
  const leave = useRef(onLeave);
  leave.current = onLeave;
  // No transform at rest: inside one, `position: fixed` would stick to this box instead of the screen.
  const transform = useTransform(gone, (g) => (g === 0 ? "none" : `translateX(${g * 100}%)`));

  useEffect(() => {
    const to = present ? 0 : 1;
    const moving = animate(gone, to, {
      // What a finger already did need not take the full time again.
      duration: still ? 0 : 0.08 + 0.18 * Math.abs(gone.get() - to),
      ease: "easeOut",
      onComplete: () => { if (!present) remove?.(); },
    });
    return () => moving.stop();
  }, [present, remove, gone, still]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !present) return;
    let from: { x: number; y: number } | null = null;
    let swiping = false;
    /** Where the finger was in the last 100 ms: two events alone say too little about its speed. */
    let trace: { x: number; at: number }[] = [];

    const settle = () => { animate(gone, 0, { duration: still ? 0 : 0.18, ease: "easeOut" }); };
    const start = (e: TouchEvent) => {
      if (swiping) settle();
      swiping = false;
      from = null;
      const t = e.touches[0];
      // Selecting and sorting hold a history entry of their own: going back ends those first.
      if (e.touches.length !== 1 || t.clientX < SYSTEM_EDGE || onOverlayEntry() || needsSideways(e.target, el)) return;
      from = { x: t.clientX, y: t.clientY };
    };
    const move = (e: TouchEvent) => {
      if (!from) return;
      const t = e.touches[0];
      if (!swiping) {
        const what = readSwipe(t.clientX - from.x, t.clientY - from.y);
        if (what === "other") from = null;
        if (what !== "back" || !from) return;
        swiping = true;
        gone.stop();
        // From here, so the page does not jump to where the finger got to meanwhile.
        from = { x: t.clientX, y: t.clientY };
        trace = [];
      }
      if (e.cancelable) e.preventDefault();
      trace = [...trace.filter((s) => e.timeStamp - s.at <= 100), { x: t.clientX, at: e.timeStamp }];
      gone.set(Math.min(1, Math.max(0, (t.clientX - from.x) / el.clientWidth)));
    };
    const end = (e: TouchEvent) => {
      if (swiping) {
        // Held still before letting go: the distance stays and the time runs on, so it is no flick any more.
        const since = trace.filter((s) => e.timeStamp - s.at <= 100);
        const speed = since.length > 1 ? (since[since.length - 1].x - since[0].x) / (e.timeStamp - since[0].at) : 0;
        if (e.type === "touchend" && swipeLeaves(gone.get(), speed)) leave.current();
        else settle();
      }
      swiping = false;
      from = null;
    };

    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, [present, gone, still]);

  return (
    <motion.div ref={ref} style={{ transform }} className={`absolute inset-0 bg-paper ${present ? "" : "pointer-events-none"}`}>
      {/* Its left edge, in sight only while it moves. */}
      <div aria-hidden className="absolute inset-y-0 -left-[1.5px] w-[1.5px] bg-line" />
      {children}
    </motion.div>
  );
}

/**
 * Beheer on a phone: the menu stays where it is, and a page slides in over it from the right. The arrow, the phone's back
 * button and a swipe to the right slide it away again. See docs/design-system.md#beheer.
 */
export function AdminSlide({ wrap }: { /** Around the page: the placeholder while it loads. */ wrap: (page: ReactNode) => ReactNode }) {
  const here = useContext(LocationContext);
  const { pathname } = here.location;
  const atMenu = pathname === routes.admin.base;
  // The menu keeps its own address while a page lies over it: its title would become that page's switch.
  const menuAt = useMemo(() => ({ ...here, location: { ...here.location, pathname: routes.admin.base, search: "" } }), [here]);
  const page = useOutlet();
  const toMenu = useToMenu();
  const gone = useMotionValue(atMenu ? 1 : 0);
  const menuTransform = useTransform(gone, (g) => (g === 1 ? "none" : `translateX(${(g - 1) * MENU_SHIFT}%)`));
  // Covered: nothing to draw, to tab to or to read out.
  const menuVisibility = useTransform(gone, (g) => (g === 0 ? "hidden" : "visible"));

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <motion.div role={atMenu ? "main" : undefined} style={{ transform: menuTransform, visibility: menuVisibility }} className="absolute inset-0 overflow-y-auto">
        <LocationContext.Provider value={menuAt}><AdminHomePage /></LocationContext.Provider>
      </motion.div>
      <AnimatePresence>
        {!atMenu && (
          <SlidingPage key="page" gone={gone} onLeave={toMenu}>
            {/* On its way out the page keeps the address it had; with the menu's it would jump to another tab. */}
            <LocationContext.Provider value={here}>
              {/* A page of its own starts at its top, not where the last one was scrolled to. */}
              <main key={pathname} className="h-full overflow-y-auto">{wrap(page)}</main>
            </LocationContext.Provider>
          </SlidingPage>
        )}
      </AnimatePresence>
    </div>
  );
}
