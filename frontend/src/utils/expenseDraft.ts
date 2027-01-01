/**
 * A new expense that is being filled in, kept while the form is open. Taking a photo of the receipt puts the camera in
 * front of the app, and the phone may then throw the page away and load it again: this brings the form back.
 * Per tab (sessionStorage), so it is gone once the app is closed.
 */
const KEY = "ankerd.expenseDraft";
/** A draft older than this is not a form that was thrown away just now. */
const MAX_AGE_MS = 30 * 60 * 1000;

export interface ExpenseDraft {
  form: Record<string, unknown>;
  splitMode: string;
  splitParticipants: string[];
  fixedAmountStr: string;
  manualRows: { participant: string; amount: number }[];
  /** Set while the rows are ticket prices filled in from the vote, with the order costs typed on top. */
  fromTickets?: boolean;
  orderCostsStr?: string;
  paymentUrl: string;
  receiptUrl: string;
  receiptRows: { id?: string; label: string; amount: string }[];
  /** The camera or gallery was in front when this was kept. */
  cameraOpen?: boolean;
  savedAt?: number;
}

/** Something was filled in by hand. The form fills in the day, the payer and the event by itself: that alone is not worth bringing back. */
export function isDraftFilled(d: ExpenseDraft): boolean {
  return !!(d.cameraOpen || String(d.form.amount ?? "").trim() || String(d.form.description ?? "").trim() || d.manualRows.length || d.paymentUrl || d.receiptUrl || d.receiptRows.length || d.fixedAmountStr);
}

/** Keeps the form, or forgets it while there is nothing in it: an empty form must not open by itself after a reload. */
export function saveExpenseDraft(draft: ExpenseDraft): void {
  if (!isDraftFilled(draft)) {
    clearExpenseDraft();
    return;
  }
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...draft, savedAt: Date.now() }));
  } catch {
    // Storage full or off: the form just is not kept.
  }
}

/** Kept by an older version of the app it can have another shape, and the form would fall over on it. */
function isDraft(d: unknown): d is ExpenseDraft {
  const x = d as ExpenseDraft | null;
  return !!x && typeof x === "object" && !!x.form && typeof x.form === "object"
    && [x.splitParticipants, x.manualRows, x.receiptRows].every(Array.isArray)
    && [x.splitMode, x.fixedAmountStr, x.paymentUrl, x.receiptUrl].every((s) => typeof s === "string");
}

export function loadExpenseDraft(): ExpenseDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    const draft: unknown = raw ? JSON.parse(raw) : null;
    return isDraft(draft) && Date.now() - (draft.savedAt ?? 0) < MAX_AGE_MS ? draft : null;
  } catch {
    return null;
  }
}

export function clearExpenseDraft(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
