/** A swipe that starts this close to the edge is the phone's own back gesture. */
export const SYSTEM_EDGE = 20;
/** Movement before it is clear what the finger is doing. */
export const SWIPE_SLOP = 10;

/** What a finger that moved this far is doing: going back (clearly to the right), something else, or not clear yet. */
export function readSwipe(dx: number, dy: number): "back" | "other" | null {
  if (Math.abs(dx) < SWIPE_SLOP && Math.abs(dy) < SWIPE_SLOP) return null;
  return dx > 0 && dx > Math.abs(dy) * 1.5 ? "back" : "other";
}

/** Let go: far enough (a third of the screen), or a quick flick to the right. Moving back to the left at the end is "never mind". */
export function swipeLeaves(progress: number, pxPerMs: number): boolean {
  if (pxPerMs < -0.2) return false;
  return progress > 0.33 || (pxPerMs > 0.3 && progress > 0.05);
}
