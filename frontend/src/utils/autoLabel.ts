/**
 * Most forms here put a `<label>` above its field in the same block, without `for`/`id`: it looks right, but a screen
 * reader announces the field as "edit text" and a tap on the label does not focus it. This pairs each such label with
 * the first field that follows it in the same block, so a new form is labelled without remembering to.
 */
const CONTROLS = "input:not([type=hidden]):not([type=file]), textarea, select";

let counter = 0;

export function associateLabels(root: ParentNode = document): void {
  root.querySelectorAll<HTMLLabelElement>("label:not([for])").forEach((label) => {
    if (label.querySelector(CONTROLS)) return; // it wraps its field
    const block = label.parentElement;
    if (!block) return;
    // The first field after the label, in its own block, and not one that something else already names.
    const control = Array.from(block.querySelectorAll<HTMLElement>(CONTROLS)).find(
      (el) => label.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && !el.hasAttribute("aria-label") && !el.hasAttribute("aria-labelledby"),
    );
    if (!control) return;
    if (!control.id) control.id = `auto-field-${++counter}`;
    // A second label for the same field would steal it: the first one wins.
    if (document.querySelector(`label[for="${control.id}"]`)) return;
    label.htmlFor = control.id;
  });
  // A search box has no label, only a hint in it; a screen reader gets that as its name.
  root.querySelectorAll<HTMLInputElement>(CONTROLS).forEach((el) => {
    const placeholder = el.getAttribute("placeholder");
    if (!placeholder || el.hasAttribute("aria-label") || el.hasAttribute("aria-labelledby")) return;
    if (el.labels && el.labels.length > 0) return;
    el.setAttribute("aria-label", placeholder.replace(/…$/, ""));
  });
}

/** Keeps `associateLabels` applied as screens, sheets and lists come and go. */
export function watchLabels(): () => void {
  let queued = false;
  const run = () => {
    queued = false;
    associateLabels();
  };
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  });
  run();
  observer.observe(document.body, { childList: true, subtree: true });
  return () => observer.disconnect();
}
