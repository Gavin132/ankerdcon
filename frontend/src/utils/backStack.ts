/**
 * The phone's back gesture (and Android's back button) for anything that lies over a page: a sheet, the story
 * viewer, a photo lightbox, a dialog. Without it the gesture goes to the *page underneath*: the router steps back,
 * or, if the overlay was the first thing opened, the app itself is left, while the overlay was never told to close.
 *
 * Each open overlay pushes a throwaway history entry, so the gesture has something of its own to consume first. All
 * overlays share one LIFO stack and one `popstate` listener: when several are open (a confirmation over a form), one
 * back press closes only the one on top, which is exactly what popping the last entry gives, since an overlay can only
 * open after the one under it.
 */
const closers: Array<() => void> = [];
let attached = false;
/** Entries of overlays that closed by themselves, still to be stepped over. */
let dropping = 0;
/** True while our own step back is on its way: its popstate is not the person asking to close anything. */
let stepping = false;

/** What `history.state` carries on an entry pushed here, to tell it apart from the router's own. */
const MARK = "ankerdSheet";

/**
 * Whether the page's current history entry is that of an open sheet. A button in a sheet that goes to another view then
 * replaces the entry; pushed after it, the entry would stay behind and take a back press that does nothing.
 */
export const onOverlayEntry = (): boolean => window.history.state?.[MARK] === true;

function onPopState() {
  if (stepping) {
    stepping = false;
    // Another overlay closed while this step was on its way: its entry is still there.
    stepBack();
    detachIfIdle();
    return;
  }
  closers.pop()?.();
}

function detachIfIdle() {
  if (closers.length === 0 && dropping === 0 && !stepping && attached) {
    window.removeEventListener("popstate", onPopState);
    attached = false;
  }
}

/**
 * Takes away the entries of overlays that closed by themselves, all in one step: several closing together (a form and
 * the sheet under it) then give one popstate, which is recognisably ours.
 */
function stepBack() {
  if (dropping === 0 || stepping) return;
  const n = dropping;
  dropping = 0;
  // Only while the entry is still the current one: if the router has since replaced or moved past it (the URL held the
  // overlay open and was rewritten, or a button in it navigated elsewhere), stepping back would undo that navigation.
  if (window.history.state?.[MARK] === true) {
    stepping = true;
    window.history.go(-n);
  } else detachIfIdle();
}

/**
 * Gives an open overlay a history entry of its own. `close` is called when the person goes back (so it must
 * actually close the overlay). Returns the cleanup to run when the overlay closes by any route: if it closed by itself
 * (the X, a save) the entry it pushed is consumed, so a *later* back press leaves the page instead of landing on a
 * dead entry; if the back gesture closed it there is nothing left to undo.
 *
 * `onOwnsEntry` tells the caller whether the entry exists right now: a sheet that closes by hand goes through
 * `history.back()` when it owns one, so that the URL it may be holding open is not rewritten first (see TripSheet).
 */
export function openBackEntry(close: () => void, onOwnsEntry?: (owns: boolean) => void): () => void {
  // Deferred a tick: React 18 StrictMode (development only) mounts, cleans up and mounts an effect again before
  // anything asynchronous runs. Pushing at once would push twice for one real open, and the phantom mount's cleanup
  // would call history.back(), whose popstate then lands on the second mount and closes the overlay as it opens.
  let cancelled = false;
  let pushed = false;
  const push = () => {
    if (cancelled) return;
    // A step back that is still on its way would swallow the entry pushed now: wait for it.
    if (stepping || dropping > 0) {
      timer = window.setTimeout(push, 10);
      return;
    }
    window.history.pushState({ [MARK]: true }, "");
    pushed = true;
    onOwnsEntry?.(true);
    closers.push(close);
    if (!attached) {
      window.addEventListener("popstate", onPopState);
      attached = true;
    }
  };
  let timer = window.setTimeout(push, 0);

  return () => {
    cancelled = true;
    window.clearTimeout(timer);
    onOwnsEntry?.(false);
    if (!pushed) return;
    // Still in the stack: the overlay closed by itself, not through a popstate.
    const at = closers.lastIndexOf(close);
    if (at !== -1) {
      closers.splice(at, 1);
      dropping++;
      window.setTimeout(stepBack, 0);
    }
    detachIfIdle();
  };
}

/** For tests: forget every overlay and detach the listener. */
export function resetBackStack() {
  closers.length = 0;
  dropping = 0;
  stepping = false;
  if (attached && typeof window !== "undefined") window.removeEventListener("popstate", onPopState);
  attached = false;
}
