/** Shared Tailwind class strings for the admin portal (flat design, see docs/design-system.md). */

/** Text input inside admin drawers: the one `input-field` (16 px, so iOS does not zoom, 48 px tall). */
export const F = "input-field";

/** Use for <select> elements. `.dark .input-field` sets the dark color-scheme so native options stay readable. */
export const FS = "input-field";

export const L = "field-label";

/** The title of a block of fields in a sheet ("Basisgegevens"). */
export const SECTION_TITLE = "section-label";

/** A block of fields in a sheet: no card and no line, space tells the blocks apart (see SheetSection). */
export const SECTION = "mt-8 space-y-4 first:mt-0";

/** Flat panel that holds a table or a list. */
export const PANEL = "card-surface overflow-hidden";

/** A checkbox with its text: the whole line is the hit area (44 px). */
export const CHECK_ROW = "flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink-2";

/** Status pill (`.pill` in index.css). */
export const PILL = "pill";
