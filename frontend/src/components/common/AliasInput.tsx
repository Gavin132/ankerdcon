import { Plus, X } from "lucide-react";
import { MAX_ALIASES, withTypedAlias } from "../../utils/aliases";

interface Props {
  id: string;
  aliases: string[];
  onChange: (aliases: string[]) => void;
  /** What is in the text field. The form keeps it, so saving can include it (`withTypedAlias`). */
  typed: string;
  onTyped: (typed: string) => void;
}

/** Nicknames, one at a time: type and press "+" (or Enter), tap a name's cross to take it off. */
export function AliasInput({ id, aliases, onChange, typed, onTyped }: Props) {
  const added = withTypedAlias(aliases, typed);

  function add() {
    if (added === aliases) return;
    onChange(added);
    onTyped("");
  }

  return (
    <>
      <div className="flex gap-2">
        <input
          id={id}
          type="text"
          maxLength={30}
          value={typed}
          onChange={(e) => onTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          className="input-field"
          placeholder="Bijnaam toevoegen…"
        />
        <button type="button" onClick={add} disabled={added === aliases} aria-label="Bijnaam toevoegen" className="btn-primary w-11 shrink-0 self-center lg:w-10">
          <Plus size={16} />
        </button>
      </div>
      {aliases.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {aliases.map((a) => (
            <span key={a} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken px-2.5 py-1 text-xs font-semibold text-ink-2">
              {a}
              <button type="button" onClick={() => onChange(aliases.filter((x) => x !== a))} aria-label={`Bijnaam ${a} verwijderen`} className="hit-area -mr-1 p-1 text-ink-3 transition-colors hover:text-bad">
                <X size={14} />
              </button>
            </span>
          ))}
        </div>
      )}
      {aliases.length >= MAX_ALIASES && <p className="mt-1.5 text-xs text-ink-3">Meer dan {MAX_ALIASES} kan niet.</p>}
    </>
  );
}
