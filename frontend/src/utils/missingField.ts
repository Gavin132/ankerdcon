/**
 * "Opslaan" is never grey: pressed too early, it shows what is still missing. Every field marked `aria-required` that is
 * empty turns red (`data-missing`, index.css) with a line under it until something is typed; the first one gets the focus.
 * Returns whether something is missing.
 */
export function showMissing(form: HTMLElement | null): boolean {
  if (!form) return false;
  const fields = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("[aria-required='true']")];
  const missing = fields.filter((f) => !f.value.trim());
  for (const f of missing) {
    if (f.dataset.missing) continue;
    f.dataset.missing = "true";
    const note = document.createElement("p");
    note.className = "field-error";
    note.textContent = "Vul dit nog in.";
    f.after(note);
    const clear = () => { delete f.dataset.missing; note.remove(); };
    f.addEventListener("input", clear, { once: true });
    f.addEventListener("change", clear, { once: true });
  }
  missing[0]?.focus();
  return missing.length > 0;
}
